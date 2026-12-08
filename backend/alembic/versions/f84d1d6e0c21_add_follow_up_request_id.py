"""add follow-up request id

Revision ID: f84d1d6e0c21
Revises: a3bf649a4798
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f84d1d6e0c21"
down_revision: Union[str, Sequence[str], None] = "a3bf649a4798"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("nodes", sa.Column("request_id", sa.String(length=64), nullable=True))
    op.create_index("ix_nodes_request_id", "nodes", ["request_id"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_nodes_request_id", table_name="nodes")
    op.drop_column("nodes", "request_id")
