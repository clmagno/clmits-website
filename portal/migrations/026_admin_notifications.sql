-- Admin notifications: an in-app feed (bell + Notifications page), optional browser
-- push per device, and optional email per event type. See _lib/adminNotify.js.

create table if not exists admin_notifications (
    id uuid primary key default gen_random_uuid(),
    kind text not null,
    title text not null,
    body text,
    link text,
    created_at timestamptz not null default now()
);
create index if not exists admin_notifications_created_idx on admin_notifications(created_at desc);

-- Per admin: everything created after last_seen_at counts as unread.
create table if not exists admin_notification_seen (
    user_id uuid primary key references users(id) on delete cascade,
    last_seen_at timestamptz not null default now()
);

-- Per admin, per event type. No row = the defaults in _lib/adminNotify.js.
create table if not exists admin_notification_prefs (
    user_id uuid not null references users(id) on delete cascade,
    kind text not null,
    email boolean not null,
    push boolean not null,
    primary key (user_id, kind)
);

-- One row per browser/device that turned on push notifications.
create table if not exists push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    endpoint text not null unique,
    p256dh text not null,
    auth text not null,
    user_agent text,
    created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions(user_id);

-- "Forgot password?" requests; an admin resets and emails a temporary password.
create table if not exists password_reset_requests (
    id uuid primary key default gen_random_uuid(),
    email text not null,
    user_id uuid references users(id) on delete cascade,
    status text not null default 'pending' check (status in ('pending', 'done', 'dismissed')),
    created_at timestamptz not null default now(),
    handled_by uuid references users(id) on delete set null,
    handled_at timestamptz
);
create index if not exists password_reset_requests_status_idx on password_reset_requests(status, created_at desc);
