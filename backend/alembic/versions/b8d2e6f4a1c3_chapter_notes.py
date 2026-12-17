"""chapter notes (fellowship notes per chapter)

Revision ID: b8d2e6f4a1c3
Revises: a3c7e9f1b2d4
Create Date: 2026-12-18
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'b8d2e6f4a1c3'
down_revision: Union[str, Sequence[str], None] = 'a3c7e9f1b2d4'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'chapter_notes',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('translation', sa.String(20), nullable=False, server_default='BSB'),
        sa.Column('book_id', sa.String(10), nullable=False),
        sa.Column('chapter', sa.Integer(), nullable=False),
        sa.Column('notes', sa.JSON(), nullable=False),
        sa.Column('source', sa.String(10), nullable=False, server_default='outline'),
        sa.Column('status', sa.String(10), nullable=False, server_default='draft'),
        sa.Column('personal_note', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('saved_at', sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint('user_id', 'translation', 'book_id', 'chapter', name='uq_chapter_note'),
    )
    op.create_index('ix_chapter_notes_id', 'chapter_notes', ['id'])
    op.create_index('ix_chapter_notes_user_id', 'chapter_notes', ['user_id'])
    op.create_index('ix_chapter_notes_status', 'chapter_notes', ['status'])
    op.create_index('ix_chapter_notes_lookup', 'chapter_notes', ['translation', 'book_id', 'chapter', 'source'])


def downgrade() -> None:
    op.drop_index('ix_chapter_notes_lookup', table_name='chapter_notes')
    op.drop_index('ix_chapter_notes_status', table_name='chapter_notes')
    op.drop_index('ix_chapter_notes_user_id', table_name='chapter_notes')
    op.drop_index('ix_chapter_notes_id', table_name='chapter_notes')
    op.drop_table('chapter_notes')
