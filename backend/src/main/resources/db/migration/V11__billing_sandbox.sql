CREATE TABLE billing_accounts (
    account_id UUID PRIMARY KEY,
    checkout_id UUID NOT NULL UNIQUE,
    checkout_expires_at TIMESTAMPTZ NOT NULL,
    checkout_url VARCHAR(2048),
    checkout_session_id VARCHAR(100),
    subscription_id VARCHAR(100) UNIQUE,
    status VARCHAR(32) NOT NULL DEFAULT 'free',
    period_end TIMESTAMPTZ,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    cancellation_pending BOOLEAN NOT NULL DEFAULT FALSE,
    generation BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Retain only routing references, not complete event/customer payloads or signature headers.
CREATE TABLE billing_events (
    id VARCHAR(100) PRIMARY KEY,
    subscription_id VARCHAR(100) NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
