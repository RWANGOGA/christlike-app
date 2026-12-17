"""engagement: activity days, reading plans, prayer list, notifications, push,
user preferences / last reading, prayer categories, repeat intercessions

Revision ID: a3c7e9f1b2d4
Revises: f2b6d8e4a9c1
Create Date: 2026-12-18 01:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a3c7e9f1b2d4'
down_revision: Union[str, Sequence[str], None] = 'f2b6d8e4a9c1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NOW = sa.text('(CURRENT_TIMESTAMP)')

USER_COLUMNS = [
    sa.Column('longest_streak', sa.Integer(), nullable=True, server_default='0'),
    sa.Column('timezone', sa.String(length=64), nullable=True),
    sa.Column('notify_prayer', sa.Boolean(), nullable=True, server_default=sa.true()),
    sa.Column('notify_chat', sa.Boolean(), nullable=True, server_default=sa.true()),
    sa.Column('notify_content', sa.Boolean(), nullable=True, server_default=sa.true()),
    sa.Column('daily_reminder_time', sa.String(length=5), nullable=True),
    sa.Column('last_reminder_on', sa.Date(), nullable=True),
    sa.Column('last_read_translation', sa.String(length=20), nullable=True),
    sa.Column('last_read_book', sa.String(length=10), nullable=True),
    sa.Column('last_read_chapter', sa.Integer(), nullable=True),
    sa.Column('last_read_at', sa.DateTime(timezone=True), nullable=True),
]


def upgrade() -> None:
    with op.batch_alter_table('users') as batch:
        for col in USER_COLUMNS:
            batch.add_column(col.copy())
    with op.batch_alter_table('prayer_requests') as batch:
        batch.add_column(sa.Column('category', sa.String(length=30), nullable=True))
    with op.batch_alter_table('prayer_intercessions') as batch:
        batch.add_column(sa.Column('last_prayed_at', sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column('times_prayed', sa.Integer(), nullable=True, server_default='1'))

    op.create_table('activity_days',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('day', sa.Date(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'day', name='_user_activity_day_uc'),
    )
    op.create_index(op.f('ix_activity_days_id'), 'activity_days', ['id'])
    op.create_index(op.f('ix_activity_days_user_id'), 'activity_days', ['user_id'])

    op.create_table('reading_plan_enrollments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('plan_id', sa.String(length=50), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'plan_id', name='_user_plan_uc'),
    )
    op.create_index(op.f('ix_reading_plan_enrollments_id'), 'reading_plan_enrollments', ['id'])
    op.create_index(op.f('ix_reading_plan_enrollments_user_id'), 'reading_plan_enrollments', ['user_id'])

    op.create_table('reading_plan_days',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('enrollment_id', sa.Integer(), nullable=False),
        sa.Column('day', sa.Integer(), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.ForeignKeyConstraint(['enrollment_id'], ['reading_plan_enrollments.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('enrollment_id', 'day', name='_plan_day_uc'),
    )
    op.create_index(op.f('ix_reading_plan_days_id'), 'reading_plan_days', ['id'])
    op.create_index(op.f('ix_reading_plan_days_enrollment_id'), 'reading_plan_days', ['enrollment_id'])

    op.create_table('prayer_follows',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('prayer_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.ForeignKeyConstraint(['prayer_id'], ['prayer_requests.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'prayer_id', name='_user_prayer_follow_uc'),
    )
    op.create_index(op.f('ix_prayer_follows_id'), 'prayer_follows', ['id'])
    op.create_index(op.f('ix_prayer_follows_user_id'), 'prayer_follows', ['user_id'])
    op.create_index(op.f('ix_prayer_follows_prayer_id'), 'prayer_follows', ['prayer_id'])

    op.create_table('notifications',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('kind', sa.String(length=30), nullable=False),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column('body', sa.Text(), nullable=True),
        sa.Column('link', sa.String(length=300), nullable=True),
        sa.Column('group_key', sa.String(length=100), nullable=True),
        sa.Column('is_read', sa.Boolean(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    for col in ('id', 'user_id', 'group_key', 'is_read', 'created_at'):
        op.create_index(op.f(f'ix_notifications_{col}'), 'notifications', [col])

    op.create_table('push_subscriptions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('endpoint', sa.String(length=600), nullable=False),
        sa.Column('p256dh', sa.String(length=200), nullable=False),
        sa.Column('auth', sa.String(length=100), nullable=False),
        sa.Column('user_agent', sa.String(length=300), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=NOW, nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('endpoint'),
    )
    op.create_index(op.f('ix_push_subscriptions_id'), 'push_subscriptions', ['id'])
    op.create_index(op.f('ix_push_subscriptions_user_id'), 'push_subscriptions', ['user_id'])


def downgrade() -> None:
    op.drop_table('push_subscriptions')
    op.drop_table('notifications')
    op.drop_table('prayer_follows')
    op.drop_table('reading_plan_days')
    op.drop_table('reading_plan_enrollments')
    op.drop_table('activity_days')
    with op.batch_alter_table('prayer_intercessions') as batch:
        batch.drop_column('times_prayed')
        batch.drop_column('last_prayed_at')
    with op.batch_alter_table('prayer_requests') as batch:
        batch.drop_column('category')
    with op.batch_alter_table('users') as batch:
        for col in reversed(USER_COLUMNS):
            batch.drop_column(col.name)
