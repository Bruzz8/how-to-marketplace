BEGIN;

-- ==========================================
-- 1. NOTIFICATIONS
-- ==========================================

CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    recipient_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    recipient_email VARCHAR(320),

    notification_type VARCHAR(80) NOT NULL,

    title VARCHAR(220) NOT NULL,
    message TEXT NOT NULL,

    action_url TEXT,

    delivery_channel VARCHAR(20) NOT NULL DEFAULT 'in_app'
        CHECK (delivery_channel IN (
            'in_app',
            'email',
            'both'
        )),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'sent',
            'failed',
            'read'
        )),

    read_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT notification_recipient_check CHECK (
        recipient_user_id IS NOT NULL
        OR recipient_email IS NOT NULL
    )
);

CREATE INDEX notifications_user_idx
    ON notifications(recipient_user_id, created_at DESC);

CREATE INDEX notifications_email_idx
    ON notifications(LOWER(recipient_email), created_at DESC)
    WHERE recipient_email IS NOT NULL;

CREATE INDEX notifications_pending_idx
    ON notifications(status, created_at)
    WHERE status IN ('pending', 'failed');

-- ==========================================
-- 2. NOTIFICATION DELIVERY ATTEMPTS
-- ==========================================

CREATE TABLE notification_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    notification_id UUID NOT NULL
        REFERENCES notifications(id) ON DELETE RESTRICT,

    channel VARCHAR(20) NOT NULL
        CHECK (channel IN ('email', 'in_app')),

    provider VARCHAR(60),

    provider_reference VARCHAR(180),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'processing',
            'sent',
            'delivered',
            'failed'
        )),

    attempt_number INTEGER NOT NULL DEFAULT 1
        CHECK (attempt_number >= 1),

    failure_reason TEXT,

    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    UNIQUE (notification_id, channel, attempt_number)
);

CREATE INDEX notification_deliveries_status_idx
    ON notification_deliveries(status, attempted_at);

-- ==========================================
-- 3. CUSTOMER SUPPORT TICKETS
-- ==========================================

CREATE TABLE support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    ticket_reference VARCHAR(80) NOT NULL UNIQUE,

    customer_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    customer_email VARCHAR(320) NOT NULL,
    customer_name VARCHAR(180),

    order_id UUID
        REFERENCES orders(id) ON DELETE RESTRICT,

    purchase_id UUID
        REFERENCES purchases(id) ON DELETE RESTRICT,

    subject VARCHAR(220) NOT NULL,

    category VARCHAR(40) NOT NULL DEFAULT 'general'
        CHECK (category IN (
            'general',
            'payment',
            'purchase_access',
            'tutorial_content',
            'creator_account',
            'refund',
            'technical_issue',
            'other'
        )),

    priority VARCHAR(20) NOT NULL DEFAULT 'normal'
        CHECK (priority IN (
            'low',
            'normal',
            'high',
            'urgent'
        )),

    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN (
            'open',
            'in_progress',
            'waiting_for_customer',
            'resolved',
            'closed'
        )),

    assigned_to UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    resolved_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX support_tickets_email_idx
    ON support_tickets(LOWER(customer_email));

CREATE INDEX support_tickets_status_idx
    ON support_tickets(status, priority, created_at);

CREATE INDEX support_tickets_assignee_idx
    ON support_tickets(assigned_to, status);

-- ==========================================
-- 4. SUPPORT CONVERSATION MESSAGES
-- ==========================================

CREATE TABLE support_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    ticket_id UUID NOT NULL
        REFERENCES support_tickets(id) ON DELETE RESTRICT,

    sender_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    sender_email VARCHAR(320),

    sender_type VARCHAR(20) NOT NULL
        CHECK (sender_type IN (
            'customer',
            'support',
            'system'
        )),

    message TEXT NOT NULL,

    is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT support_message_sender_check CHECK (
        (sender_type = 'system')
        OR
        (sender_type = 'customer' AND sender_email IS NOT NULL)
        OR
        (sender_type = 'support' AND sender_user_id IS NOT NULL)
    ),

    CONSTRAINT support_internal_note_check CHECK (
        is_internal_note = FALSE OR sender_type = 'support'
    )
);

CREATE INDEX support_messages_ticket_idx
    ON support_messages(ticket_id, created_at);

COMMIT;
