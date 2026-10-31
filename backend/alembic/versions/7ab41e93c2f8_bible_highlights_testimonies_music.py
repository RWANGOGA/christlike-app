"""bible highlights, testimonies, worship music, prayer lifecycle

Revision ID: 7ab41e93c2f8
Revises: 3f9c2a71b8d4
Create Date: 2026-10-31 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7ab41e93c2f8'
down_revision: Union[str, Sequence[str], None] = '3f9c2a71b8d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # --- Bible highlights: reference-keyed, replaces the dead verse_id-FK table ---
    op.drop_index(op.f('ix_user_highlights_id'), table_name='user_highlights')
    op.drop_table('user_highlights')
    op.create_table('verse_highlights',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('translation', sa.String(length=20), nullable=False),
    sa.Column('book_id', sa.String(length=10), nullable=False),
    sa.Column('chapter', sa.Integer(), nullable=False),
    sa.Column('verse_start', sa.Integer(), nullable=False),
    sa.Column('verse_end', sa.Integer(), nullable=False),
    sa.Column('color', sa.String(length=20), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_verse_highlights_id'), 'verse_highlights', ['id'], unique=False)
    op.create_index(op.f('ix_verse_highlights_user_id'), 'verse_highlights', ['user_id'], unique=False)

    # user_notes: verse_id FK (to an always-empty table) -> plain verse reference string
    with op.batch_alter_table('user_notes') as batch_op:
        batch_op.drop_column('verse_id')
        batch_op.add_column(sa.Column('verse_ref', sa.String(length=40), nullable=True))

    # --- Sermon uploads ---
    with op.batch_alter_table('sermons') as batch_op:
        batch_op.add_column(sa.Column('video_source', sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column('video_public_id', sa.String(length=255), nullable=True))
        batch_op.add_column(sa.Column('duration_seconds', sa.Integer(), nullable=True))
    op.execute("UPDATE sermons SET video_source = 'url' WHERE video_source IS NULL")

    # --- Prayer lifecycle ---
    with op.batch_alter_table('prayer_requests') as batch_op:
        batch_op.add_column(sa.Column('answered_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('answered_note', sa.Text(), nullable=True))
    op.create_table('prayer_intercessions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('prayer_id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['prayer_id'], ['prayer_requests.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'prayer_id', name='_user_prayer_uc')
    )
    op.create_index(op.f('ix_prayer_intercessions_id'), 'prayer_intercessions', ['id'], unique=False)

    # --- Testimonies ---
    op.create_table('testimonies',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('title', sa.String(length=255), nullable=False),
    sa.Column('story', sa.Text(), nullable=False),
    sa.Column('category', sa.String(length=50), nullable=True),
    sa.Column('is_anonymous', sa.Boolean(), nullable=True),
    sa.Column('media_url', sa.String(length=500), nullable=True),
    sa.Column('media_public_id', sa.String(length=255), nullable=True),
    sa.Column('media_type', sa.String(length=10), nullable=True),
    sa.Column('is_approved', sa.Boolean(), nullable=True),
    sa.Column('prayer_id', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['prayer_id'], ['prayer_requests.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_testimonies_id'), 'testimonies', ['id'], unique=False)
    op.create_index(op.f('ix_testimonies_is_approved'), 'testimonies', ['is_approved'], unique=False)
    op.create_index(op.f('ix_testimonies_user_id'), 'testimonies', ['user_id'], unique=False)

    # --- Worship music ---
    op.create_table('songs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('uploader_id', sa.Integer(), nullable=False),
    sa.Column('title', sa.String(length=255), nullable=False),
    sa.Column('artist', sa.String(length=255), nullable=False),
    sa.Column('album', sa.String(length=255), nullable=True),
    sa.Column('genre', sa.String(length=50), nullable=True),
    sa.Column('lyrics', sa.Text(), nullable=True),
    sa.Column('artwork_url', sa.String(length=500), nullable=True),
    sa.Column('audio_url', sa.String(length=500), nullable=False),
    sa.Column('audio_public_id', sa.String(length=255), nullable=True),
    sa.Column('duration_seconds', sa.Integer(), nullable=True),
    sa.Column('play_count', sa.Integer(), nullable=True),
    sa.Column('is_approved', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['uploader_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_songs_id'), 'songs', ['id'], unique=False)
    op.create_index(op.f('ix_songs_is_approved'), 'songs', ['is_approved'], unique=False)
    op.create_index(op.f('ix_songs_uploader_id'), 'songs', ['uploader_id'], unique=False)
    op.create_table('song_favorites',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('song_id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['song_id'], ['songs.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'song_id', name='_user_song_uc')
    )
    op.create_index(op.f('ix_song_favorites_id'), 'song_favorites', ['id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_song_favorites_id'), table_name='song_favorites')
    op.drop_table('song_favorites')
    op.drop_index(op.f('ix_songs_uploader_id'), table_name='songs')
    op.drop_index(op.f('ix_songs_is_approved'), table_name='songs')
    op.drop_index(op.f('ix_songs_id'), table_name='songs')
    op.drop_table('songs')
    op.drop_index(op.f('ix_testimonies_user_id'), table_name='testimonies')
    op.drop_index(op.f('ix_testimonies_is_approved'), table_name='testimonies')
    op.drop_index(op.f('ix_testimonies_id'), table_name='testimonies')
    op.drop_table('testimonies')
    op.drop_index(op.f('ix_prayer_intercessions_id'), table_name='prayer_intercessions')
    op.drop_table('prayer_intercessions')
    with op.batch_alter_table('prayer_requests') as batch_op:
        batch_op.drop_column('answered_note')
        batch_op.drop_column('answered_at')
    with op.batch_alter_table('sermons') as batch_op:
        batch_op.drop_column('duration_seconds')
        batch_op.drop_column('video_public_id')
        batch_op.drop_column('video_source')
    with op.batch_alter_table('user_notes') as batch_op:
        batch_op.drop_column('verse_ref')
        batch_op.add_column(sa.Column('verse_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key('user_notes_verse_id_fkey', 'bible_verses', ['verse_id'], ['id'])
    op.drop_index(op.f('ix_verse_highlights_user_id'), table_name='verse_highlights')
    op.drop_index(op.f('ix_verse_highlights_id'), table_name='verse_highlights')
    op.drop_table('verse_highlights')
    op.create_table('user_highlights',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=True),
    sa.Column('verse_id', sa.Integer(), nullable=True),
    sa.Column('highlight_text', sa.Text(), nullable=True),
    sa.Column('color', sa.String(length=20), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.ForeignKeyConstraint(['verse_id'], ['bible_verses.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_user_highlights_id'), 'user_highlights', ['id'], unique=False)
