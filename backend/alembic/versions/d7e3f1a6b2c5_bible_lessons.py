"""bible lessons (chapter lessons with cross-reference connections)

Revision ID: d7e3f1a6b2c5
Revises: c41d8e2b9a10
Create Date: 2026-12-17 11:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd7e3f1a6b2c5'
down_revision: Union[str, Sequence[str], None] = 'c41d8e2b9a10'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('bible_lessons',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('translation', sa.String(length=20), nullable=False),
        sa.Column('book_id', sa.String(length=10), nullable=False),
        sa.Column('chapter', sa.Integer(), nullable=False),
        sa.Column('verse_start', sa.Integer(), nullable=False),
        sa.Column('verse_end', sa.Integer(), nullable=False),
        sa.Column('key_verse', sa.Integer(), nullable=True),
        sa.Column('key_verse_text', sa.Text(), nullable=True),
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('summary', sa.Text(), nullable=True),
        sa.Column('explanation', sa.Text(), nullable=True),
        sa.Column('application', sa.Text(), nullable=True),
        sa.Column('reflection_question', sa.Text(), nullable=True),
        sa.Column('prayer', sa.Text(), nullable=True),
        sa.Column('connections', sa.JSON(), nullable=False),
        sa.Column('source', sa.String(length=10), nullable=False),
        sa.Column('status', sa.String(length=10), nullable=False),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_bible_lessons_id'), 'bible_lessons', ['id'], unique=False)
    op.create_index(op.f('ix_bible_lessons_user_id'), 'bible_lessons', ['user_id'], unique=False)
    op.create_index(op.f('ix_bible_lessons_status'), 'bible_lessons', ['status'], unique=False)
    op.create_index('ix_bible_lessons_user_chapter', 'bible_lessons', ['user_id', 'translation', 'book_id', 'chapter'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_bible_lessons_user_chapter', table_name='bible_lessons')
    op.drop_index(op.f('ix_bible_lessons_status'), table_name='bible_lessons')
    op.drop_index(op.f('ix_bible_lessons_user_id'), table_name='bible_lessons')
    op.drop_index(op.f('ix_bible_lessons_id'), table_name='bible_lessons')
    op.drop_table('bible_lessons')
