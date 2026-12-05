"""Persist dislikes on community posts.

Revision ID: 0008_discussion_dislikes
Revises: 0007_community_engagement
"""

import sqlalchemy as sa
from alembic import op

revision = "0008_discussion_dislikes"
down_revision = "0007_community_engagement"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_dislikes",
        sa.Column(
            "post_id",
            sa.BigInteger(),
            sa.ForeignKey("discussion_entries.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
    )
    op.create_index("discussion_dislikes_user", "discussion_dislikes", ["user_id"])


def downgrade() -> None:
    op.drop_table("discussion_dislikes")
