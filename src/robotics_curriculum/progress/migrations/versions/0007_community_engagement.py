"""Persist community view counts, like relationships and follows.

Revision ID: 0007_community_engagement
Revises: 0006_discussion
"""

import sqlalchemy as sa
from alembic import op

revision = "0007_community_engagement"
down_revision = "0006_discussion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_views",
        sa.Column(
            "post_id",
            sa.BigInteger(),
            sa.ForeignKey("discussion_entries.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("count", sa.BigInteger(), nullable=False),
    )
    op.create_table(
        "discussion_likes",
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
    op.create_index("discussion_likes_user", "discussion_likes", ["user_id"])
    op.create_table(
        "community_follows",
        sa.Column(
            "follower_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "followed_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.CheckConstraint("follower_id <> followed_id", name="community_follow_distinct_users"),
    )
    op.create_index(
        "community_follows_followed", "community_follows", ["followed_id", "follower_id"]
    )


def downgrade() -> None:
    op.drop_table("community_follows")
    op.drop_table("discussion_likes")
    op.drop_table("discussion_views")
