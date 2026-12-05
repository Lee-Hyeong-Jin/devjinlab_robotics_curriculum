"""Save community posts and persist uploaded discussion images.

Revision ID: 0009_discussion_images_saved
Revises: 0008_discussion_dislikes
"""

import sqlalchemy as sa
from alembic import op

revision = "0009_discussion_images_saved"
down_revision = "0008_discussion_dislikes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_saved",
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "post_id",
            sa.BigInteger(),
            sa.ForeignKey("discussion_entries.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.create_index("discussion_saved_post", "discussion_saved", ["post_id"])
    op.create_table(
        "discussion_images",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column(
            "entry_id",
            sa.BigInteger(),
            sa.ForeignKey("discussion_entries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("media_type", sa.Text(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
    )
    op.create_index("discussion_images_entry", "discussion_images", ["entry_id"])


def downgrade() -> None:
    op.drop_table("discussion_images")
    op.drop_table("discussion_saved")
