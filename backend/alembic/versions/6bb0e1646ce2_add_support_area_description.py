"""add_support_area_description

Revision ID: 6bb0e1646ce2
Revises: ebffe6c4a071
Create Date: 2026-12-19 00:48:19.638765
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = '6bb0e1646ce2'
down_revision = 'ebffe6c4a071'
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    cols = {c["name"] for c in inspect(bind).get_columns("support_areas")}
    if "description" not in cols:
        with op.batch_alter_table("support_areas", schema=None) as batch_op:
            batch_op.add_column(
                sa.Column("description", sa.String(length=255), nullable=False, server_default="")
            )


def downgrade() -> None:
    bind = op.get_bind()
    cols = {c["name"] for c in inspect(bind).get_columns("support_areas")}
    if "description" in cols:
        with op.batch_alter_table("support_areas", schema=None) as batch_op:
            batch_op.drop_column("description")
