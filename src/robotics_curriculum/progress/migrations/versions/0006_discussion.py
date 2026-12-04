"""Persist lesson comments, community posts and replies.

Revision ID: 0006_discussion
Revises: 0005_ops_local_day
"""

import sqlalchemy as sa
from alembic import op

revision = "0006_discussion"
down_revision = "0005_ops_local_day"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_entries",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("lesson_id", sa.Text()),
        sa.Column(
            "thread_id",
            sa.BigInteger(),
            sa.ForeignKey("discussion_entries.id", ondelete="CASCADE"),
        ),
        sa.Column("title", sa.Text()),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(title IS NOT NULL AND lesson_id IS NULL AND thread_id IS NULL) OR "
            "(title IS NULL AND ((lesson_id IS NOT NULL AND thread_id IS NULL) OR "
            "(lesson_id IS NULL AND thread_id IS NOT NULL)))",
            name="discussion_entry_context",
        ),
    )
    op.create_index("discussion_lesson_page", "discussion_entries", ["lesson_id", "id"])
    op.create_index("discussion_thread_page", "discussion_entries", ["thread_id", "id"])


def downgrade() -> None:
    op.drop_table("discussion_entries")
