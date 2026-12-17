"""AI voice clones (user_voices) and cached chapter audio (voice_chapters)

Revision ID: e5a9c3d1f7b4
Revises: d7e3f1a6b2c5
Create Date: 2026-12-17 11:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e5a9c3d1f7b4'
down_revision: Union[str, Sequence[str], None] = 'd7e3f1a6b2c5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('user_voices',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('provider', sa.String(length=20), nullable=False),
        sa.Column('provider_voice_id', sa.String(length=100), nullable=False),
        sa.Column('name', sa.String(length=120), nullable=False),
        sa.Column('consent_text', sa.Text(), nullable=False),
        sa.Column('consented_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id'),
    )
    op.create_index(op.f('ix_user_voices_id'), 'user_voices', ['id'], unique=False)
    op.create_table('voice_chapters',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('provider_voice_id', sa.String(length=100), nullable=False),
        sa.Column('translation', sa.String(length=20), nullable=False),
        sa.Column('book_id', sa.String(length=10), nullable=False),
        sa.Column('chapter', sa.Integer(), nullable=False),
        sa.Column('audio_url', sa.String(length=500), nullable=False),
        sa.Column('storage', sa.String(length=20), nullable=False),
        sa.Column('storage_key', sa.String(length=255), nullable=False),
        sa.Column('characters', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('provider_voice_id', 'translation', 'book_id', 'chapter', name='_voice_chapter_uc'),
    )
    op.create_index(op.f('ix_voice_chapters_id'), 'voice_chapters', ['id'], unique=False)
    op.create_index(op.f('ix_voice_chapters_user_id'), 'voice_chapters', ['user_id'], unique=False)
    op.create_index(op.f('ix_voice_chapters_created_at'), 'voice_chapters', ['created_at'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_voice_chapters_created_at'), table_name='voice_chapters')
    op.drop_index(op.f('ix_voice_chapters_user_id'), table_name='voice_chapters')
    op.drop_index(op.f('ix_voice_chapters_id'), table_name='voice_chapters')
    op.drop_table('voice_chapters')
    op.drop_index(op.f('ix_user_voices_id'), table_name='user_voices')
    op.drop_table('user_voices')
