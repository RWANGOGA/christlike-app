"""drop unused bible tables, invalidate plain-text reset tokens

Bible text is proxied from bible.helloao.org and was never stored, so the
bible_books / bible_chapters / bible_verses tables were always empty.

Reset tokens are now stored as SHA-256 hashes; any outstanding plain-text
tokens are cleared (users simply request a new reset link).

Revision ID: c41d8e2b9a10
Revises: 7ab41e93c2f8
Create Date: 2026-12-17 10:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c41d8e2b9a10'
down_revision: Union[str, Sequence[str], None] = '7ab41e93c2f8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index(op.f('ix_bible_verses_id'), table_name='bible_verses')
    op.drop_table('bible_verses')
    op.drop_index(op.f('ix_bible_chapters_id'), table_name='bible_chapters')
    op.drop_table('bible_chapters')
    op.drop_index(op.f('ix_bible_books_id'), table_name='bible_books')
    op.drop_table('bible_books')
    op.execute("UPDATE users SET reset_token = NULL, reset_token_expires = NULL")


def downgrade() -> None:
    op.create_table('bible_books',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('testament', sa.String(length=10), nullable=True),
        sa.Column('chapters_count', sa.Integer(), nullable=True),
        sa.Column('order_index', sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_bible_books_id'), 'bible_books', ['id'], unique=False)
    op.create_table('bible_chapters',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('book_id', sa.Integer(), nullable=True),
        sa.Column('chapter_number', sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(['book_id'], ['bible_books.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_bible_chapters_id'), 'bible_chapters', ['id'], unique=False)
    op.create_table('bible_verses',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('chapter_id', sa.Integer(), nullable=True),
        sa.Column('verse_number', sa.Integer(), nullable=True),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('translation', sa.String(length=20), nullable=True),
        sa.ForeignKeyConstraint(['chapter_id'], ['bible_chapters.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_bible_verses_id'), 'bible_verses', ['id'], unique=False)
