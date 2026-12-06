"""The auth store on PostgreSQL: Alembic 0003 must produce a schema SqlAuthStore can use.

``SqlAuthStore.from_url`` only calls ``create_all`` for SQLite; on PostgreSQL the schema comes
from Alembic, so these tests migrate a clean database first. That makes a mismatch between
revision 0003 and ``auth.schema`` show up as a failing operation, not just a failing diff
(``test_postgres_store.py::test_auth_migration_matches_auth_schema`` checks the diff).
Skipped together with the other PostgreSQL tests when no server is available.
"""

from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from robotics_curriculum.api import cli as api_cli
from robotics_curriculum.api.app import create_app
from robotics_curriculum.api.deps import open_progress_store
from robotics_curriculum.api.settings import Settings
from robotics_curriculum.auth.models import Role, Scope, TokenKind, UserStatus
from robotics_curriculum.auth.service import (
    AuthConfig,
    AuthError,
    AuthService,
    Context,
    Forbidden,
    Principal,
)
from robotics_curriculum.auth.store import SqlAuthStore
from robotics_curriculum.cli import app as cli_app
from robotics_curriculum.progress import postgres as pg
from test_auth import CURRICULUM, PASSWORD, VECTORS, signup

T0 = datetime(2026, 11, 11, 9, 0, tzinfo=UTC)


@pytest.fixture
def auth_store(clean_postgres_url: str) -> Iterator[SqlAuthStore]:
    engine = pg.make_engine(clean_postgres_url)
    pg.upgrade(engine)  # 0001 -> 0003, the only way the auth tables appear on PostgreSQL
    store = SqlAuthStore(engine)
    yield store
    store.close()


def test_schema_from_migration_is_complete(auth_store: SqlAuthStore) -> None:
    assert auth_store.schema_ready() is True


def test_user_session_token_round_trip(auth_store: SqlAuthStore) -> None:
    user = auth_store.create_user("Learner@Example.COM".lower(), "argon2-hash", Role.LEARNER, T0)
    assert user.id is not None
    assert auth_store.get_user(user.id) == user
    # lower(email) unique index: lookup is case-insensitive
    found = auth_store.get_user_by_email("LEARNER@example.com")
    assert found is not None and found.id == user.id
    assert auth_store.password_hash(user.id) == "argon2-hash"
    assert auth_store.count_users() == 1

    session = auth_store.create_session(
        user.id, "tok-hash", "csrf-hash", T0, T0 + timedelta(days=14), "203.0.113.7", "pytest"
    )
    assert auth_store.session_by_token("tok-hash") is not None
    assert [s.id for s in auth_store.list_sessions(user.id, T0)] == [session.id]
    assert auth_store.revoke_session(session.id, T0, user_id=user.id) is True
    revoked = auth_store.session_by_token("tok-hash")
    assert revoked is not None and revoked.revoked_at == T0  # the row stays, marked revoked
    assert auth_store.list_sessions(user.id, T0) == []

    token = auth_store.create_token(
        user.id, "ci", "pat-hash", "rc_abcd", [Scope.READ_PROGRESS], T0, None
    )
    assert auth_store.token_by_hash("pat-hash") is not None
    assert auth_store.revoke_token(token.id, user.id, T0) is True


def test_duplicate_email_is_rejected_by_the_migrated_index(auth_store: SqlAuthStore) -> None:
    auth_store.create_user("dup@example.com", None, Role.LEARNER, T0)
    with pytest.raises(Exception, match=r"(?i)unique|duplicate"):
        auth_store.create_user("dup@example.com", None, Role.LEARNER, T0)


def test_one_time_token_and_login_attempts(auth_store: SqlAuthStore) -> None:
    user = auth_store.create_user("reset@example.com", None, Role.LEARNER, T0)
    auth_store.create_one_time(
        user.id, TokenKind.RESET_PASSWORD, "ott-hash", T0, T0 + timedelta(hours=1)
    )
    assert auth_store.consume_one_time("ott-hash", TokenKind.RESET_PASSWORD, T0) == user.id
    assert (
        auth_store.consume_one_time("ott-hash", TokenKind.RESET_PASSWORD, T0) is None
    )  # single use

    auth_store.record_login("reset@example.com", "203.0.113.7", False, T0)
    auth_store.record_login("reset@example.com", "203.0.113.7", False, T0)
    auth_store.record_login("reset@example.com", "203.0.113.8", True, T0)
    by_email, by_ip = auth_store.failed_logins(
        "reset@example.com", "203.0.113.7", T0 - timedelta(minutes=5)
    )
    assert (by_email, by_ip) == (2, 2)


def test_audit_entries_survive_user_erasure(auth_store: SqlAuthStore) -> None:
    user = auth_store.create_user("gone@example.com", None, Role.LEARNER, T0)
    auth_store.audit(
        "auth.login.success",
        T0,
        actor_user_id=user.id,
        actor_ip="203.0.113.7",
        target_type="user",
        target_id=str(user.id),
        detail={"method": "password"},
        request_id="req-1",
    )
    auth_store.erase_user(user.id, T0 + timedelta(minutes=1))
    # audit_log.actor_user_id has no FK, so the entry outlives the account
    assert [entry.action for entry in auth_store.list_audit(limit=10)] == ["auth.login.success"]


@pytest.mark.parametrize("delete", [False, True])
def test_concurrent_admin_access_changes_keep_an_active_admin(
    auth_store: SqlAuthStore, clean_postgres_url: str, delete: bool
) -> None:
    first = auth_store.create_user("first@example.com", None, Role.ADMIN, T0)
    second = auth_store.create_user("second@example.com", None, Role.ADMIN, T0)
    other_store = SqlAuthStore.from_url(clean_postgres_url)
    config = AuthConfig()
    service = AuthService(auth_store, config=config)
    other = AuthService(other_store, config=config)
    start = Barrier(2, timeout=10)

    def disable_second() -> int:
        start.wait()
        try:
            service.admin_update_user(first, second.id, Context(), status=UserStatus.DISABLED)
        except AuthError as exc:
            return exc.status
        return 200

    def remove_first() -> int:
        start.wait()
        try:
            if delete:
                other.delete_account(Principal(first), None, Context())
            else:
                other.admin_update_user(second, first.id, Context(), role=Role.AUTHOR)
        except AuthError as exc:
            return exc.status
        return 200

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(disable_second)
            b = pool.submit(remove_first)
            outcomes = sorted([a.result(timeout=15), b.result(timeout=15)])
        assert outcomes in ([200, 401], [200, 403], [200, 409])
        assert auth_store.count_users(role=Role.ADMIN, status=UserStatus.ACTIVE) == 1
    finally:
        other_store.close()


def test_failed_revocation_rolls_back_account_disable(
    auth_store: SqlAuthStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = auth_store.create_user("admin@example.com", None, Role.ADMIN, T0)
    learner = auth_store.create_user("learner@example.com", None, Role.LEARNER, T0)
    auth_store.create_session(
        learner.id, "session-hash", "csrf-hash", T0, T0 + timedelta(days=1), None, None
    )
    service = AuthService(auth_store, config=AuthConfig(), clock=lambda: T0)

    def fail_revocation(user_id: int, now: datetime) -> int:
        raise RuntimeError("revocation failed")

    monkeypatch.setattr(auth_store, "revoke_user_tokens", fail_revocation)
    with pytest.raises(RuntimeError, match="revocation failed"):
        service.admin_update_user(admin, learner.id, Context(), status=UserStatus.DISABLED)

    assert service.get_user(learner.id).status is UserStatus.ACTIVE
    session = auth_store.session_by_token("session-hash")
    assert session is not None and session.revoked_at is None
    assert auth_store.list_audit(limit=5, action_prefix="user.disabled") == []


def test_admin_revocation_is_audited_atomically_and_rechecks_the_actor(
    auth_store: SqlAuthStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = auth_store.create_user("admin@example.com", None, Role.ADMIN, T0)
    learner = auth_store.create_user("learner@example.com", None, Role.LEARNER, T0)
    session = auth_store.create_session(
        learner.id, "session-hash", "csrf-hash", T0, T0 + timedelta(days=1), None, None
    )
    service = AuthService(auth_store, config=AuthConfig(), clock=lambda: T0)

    def fail_audit(*_args: object, **_kwargs: object) -> int:
        raise RuntimeError("audit write failed")

    with monkeypatch.context() as patch:
        patch.setattr(auth_store, "audit", fail_audit)
        with pytest.raises(RuntimeError, match="audit write failed"):
            service.admin_revoke_sessions(admin, learner.id, Context())

    assert [entry.id for entry in auth_store.list_sessions(learner.id, T0)] == [session.id]
    auth_store.update_user(admin.id, T0, role=Role.LEARNER)
    with pytest.raises(Forbidden):
        service.admin_revoke_sessions(admin, learner.id, Context())
    assert [entry.id for entry in auth_store.list_sessions(learner.id, T0)] == [session.id]


@pytest.mark.parametrize("failure", ["erase_user", "audit"])
def test_postgres_account_deletion_rolls_back_learning_and_monitoring(
    clean_postgres_url: str,
    tmp_path: Path,
    failure: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = pg.make_engine(clean_postgres_url)
    try:
        pg.upgrade(engine)
    finally:
        engine.dispose()
    settings = Settings(
        curriculum_dir=CURRICULUM,
        data_dir=tmp_path,
        auth_mode="server",
        database_url=clean_postgres_url,
    )
    app = create_app(settings, clock=lambda: T0, auth_config=AuthConfig(), mailer=None)
    account = signup(app, "erase@example.org")
    another = signup(app, "another@example.org")
    with TestClient(app, base_url="https://testserver", raise_server_exceptions=False) as client:
        signed_in = client.post(
            "/api/v1/auth/login", json={"email": account["email"], "password": PASSWORD}
        )
        assert signed_in.status_code == 200
        client.headers["X-CSRF-Token"] = signed_in.json()["csrf_token"]
        assert client.post("/api/v1/progress/done", json={"lesson_id": VECTORS}).status_code == 200
        auth = app.state.rc.auth
        ops = app.state.rc.ops.store
        ops.add_request_error(
            at=T0,
            method="GET",
            route="/test",
            path="/test",
            status=500,
            duration_ms=1,
            request_id="before-erasure",
            user_id=account["id"],
            error_type=None,
            error_message=None,
        )
        progress = open_progress_store(settings)

        def refuse(*_args: object, **_kwargs: object) -> None:
            raise RuntimeError("injected erasure failure")

        try:
            with monkeypatch.context() as patch:
                patch.setattr(auth.store, failure, refuse)
                result = client.request("DELETE", "/api/v1/me", json={"password": PASSWORD})
            assert result.status_code == 500
            assert client.get("/api/v1/me").status_code == 200
            assert len(progress.list_lessons(user_id=account["id"])) == 1
            original = next(
                row for row in ops.request_errors(100) if row.request_id == "before-erasure"
            )
            assert original.user_id == account["id"]

            assert (
                client.request("DELETE", "/api/v1/me", json={"password": PASSWORD}).status_code
                == 204
            )
            assert client.get("/api/v1/me").status_code == 401
            assert progress.list_lessons(user_id=account["id"]) == []
            detached = next(
                row for row in ops.request_errors(100) if row.request_id == "before-erasure"
            )
            assert detached.user_id is None
            assert auth.get_user(another["id"]).is_active
            assert auth.get_user(account["id"]).status is UserStatus.DELETED
        finally:
            progress.close()
            auth.store.close()


def test_audit_anonymization_command(
    auth_store: SqlAuthStore, clean_postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RC_AUTH_MODE", "server")
    monkeypatch.setenv("RC_DATABASE_URL", clean_postgres_url)
    monkeypatch.setenv("RC_AUTH_AUDIT_RETENTION_DAYS", "30")
    monkeypatch.setattr(api_cli, "_now", lambda: T0)
    cutoff = T0 - timedelta(days=30)
    for action, at in (
        ("test.old", cutoff - timedelta(seconds=1)),
        ("test.boundary", cutoff),
        ("test.new", cutoff + timedelta(seconds=1)),
    ):
        auth_store.audit(
            action, at, actor_user_id=1, actor_ip="192.0.2.1", target_type="user", target_id="2"
        )

    runner = CliRunner()
    command = ["api", "anonymize-audit"]
    preview = runner.invoke(cli_app, command)
    assert preview.exit_code == 0, preview.output
    assert "eligible (no changes): 1" in preview.output
    assert all(row.actor_ip for row in auth_store.list_audit(5))

    monkeypatch.setenv("RC_AUTH_AUDIT_RETENTION_DAYS", "0")
    refused = runner.invoke(cli_app, [*command, "--apply"])
    assert refused.exit_code == 1
    assert all(row.actor_ip for row in auth_store.list_audit(5))
    monkeypatch.setenv("RC_AUTH_AUDIT_RETENTION_DAYS", "30")

    applied = runner.invoke(cli_app, [*command, "--apply"])
    assert applied.exit_code == 0, applied.output
    assert "anonymized: 1" in applied.output
    rows = {row.action: row for row in auth_store.list_audit(5)}
    assert rows["test.old"].actor_user_id is None
    assert rows["test.old"].actor_ip is None
    assert rows["test.old"].target_id == "2"
    assert rows["test.boundary"].actor_ip == rows["test.new"].actor_ip == "192.0.2.1"
    repeated = runner.invoke(cli_app, [*command, "--apply"])
    assert repeated.exit_code == 0, repeated.output
    assert "anonymized: 0" in repeated.output
