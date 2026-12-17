"""chat replies (chat_messages.reply_to_id) and reactions (chat_reactions)

Revision ID: f2b6d8e4a9c1
Revises: e5a9c3d1f7b4
Create Date: 2026-12-17 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f2b6d8e4a9c1'
down_revision: Union[str, Sequence[str], None] = 'e5a9c3d1f7b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('chat_messages') as batch:
        batch.add_column(sa.Column('reply_to_id', sa.String(length=36), nullable=True))
        batch.create_foreign_key('fk_chat_messages_reply_to', 'chat_messages', ['reply_to_id'], ['id'], ondelete='SET NULL')
    op.create_table('chat_reactions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('message_id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('emoji', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=True),
        sa.ForeignKeyConstraint(['message_id'], ['chat_messages.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('message_id', 'user_id', 'emoji', name='_chat_reaction_uc'),
    )
    op.create_index(op.f('ix_chat_reactions_id'), 'chat_reactions', ['id'], unique=False)
    op.create_index(op.f('ix_chat_reactions_message_id'), 'chat_reactions', ['message_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_chat_reactions_message_id'), table_name='chat_reactions')
    op.drop_index(op.f('ix_chat_reactions_id'), table_name='chat_reactions')
    op.drop_table('chat_reactions')
    with op.batch_alter_table('chat_messages') as batch:
        batch.drop_constraint('fk_chat_messages_reply_to', type_='foreignkey')
        batch.drop_column('reply_to_id')
