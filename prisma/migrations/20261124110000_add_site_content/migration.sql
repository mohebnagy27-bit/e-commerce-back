-- Adds database-backed storefront content without touching existing application data.
CREATE TABLE "site_content" (
    "id" UUID NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_content_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "site_content_key_key" ON "site_content"("key");
CREATE INDEX "site_content_is_active_sort_order_idx" ON "site_content"("is_active", "sort_order");

CREATE TABLE "contact_messages" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "message" TEXT NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contact_messages_read_at_created_at_idx" ON "contact_messages"("read_at", "created_at");

CREATE TABLE "site_assets" (
    "id" UUID NOT NULL,
    "section_key" VARCHAR(80),
    "url" TEXT NOT NULL,
    "public_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "site_assets_public_id_key" ON "site_assets"("public_id");
CREATE INDEX "site_assets_section_key_created_at_idx" ON "site_assets"("section_key", "created_at");
