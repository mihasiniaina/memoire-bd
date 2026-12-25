-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "assistant";

-- CreateEnum
CREATE TYPE "assistant"."role_message" AS ENUM ('utilisateur', 'assistant');

-- CreateEnum
CREATE TYPE "assistant"."statut_action" AS ENUM ('en_attente', 'en_cours', 'executee', 'annulee', 'echouee');

-- CreateTable
CREATE TABLE "assistant"."conversations" (
    "id" UUID NOT NULL,
    "utilisateur_id" INTEGER NOT NULL,
    "titre" VARCHAR(120) NOT NULL,
    "epinglee" BOOLEAN NOT NULL DEFAULT false,
    "creee_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant"."messages" (
    "id" BIGSERIAL NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" "assistant"."role_message" NOT NULL,
    "saisi" BOOLEAN NOT NULL DEFAULT false,
    "texte" TEXT NOT NULL,
    "jetons_entree" INTEGER NOT NULL DEFAULT 0,
    "jetons_sortie" INTEGER NOT NULL DEFAULT 0,
    "cree_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant"."actions" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "outil" VARCHAR(64) NOT NULL,
    "arguments" JSONB NOT NULL,
    "proposition" JSONB NOT NULL,
    "statut" "assistant"."statut_action" NOT NULL DEFAULT 'en_attente',
    "resultat" TEXT,
    "expire_le" TIMESTAMPTZ(6) NOT NULL,
    "creee_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidee_le" TIMESTAMPTZ(6),

    CONSTRAINT "actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant"."elements" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "titre" VARCHAR(120) NOT NULL,
    "html" TEXT NOT NULL,
    "cree_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "elements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "elements_conversation_id_idx" ON "assistant"."elements"("conversation_id");

-- CreateIndex
CREATE INDEX "conversations_utilisateur_id_epinglee_active_le_idx" ON "assistant"."conversations"("utilisateur_id", "epinglee", "active_le");

-- CreateIndex
CREATE INDEX "messages_conversation_id_id_idx" ON "assistant"."messages"("conversation_id", "id");

-- CreateIndex
CREATE INDEX "messages_cree_le_idx" ON "assistant"."messages"("cree_le");

-- CreateIndex
CREATE INDEX "actions_conversation_id_idx" ON "assistant"."actions"("conversation_id");

-- AddForeignKey
ALTER TABLE "assistant"."conversations" ADD CONSTRAINT "conversations_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant"."messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant"."conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant"."elements" ADD CONSTRAINT "elements_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant"."conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant"."actions" ADD CONSTRAINT "actions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant"."conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Droit d'utiliser l'assistant, donné au rôle ADMIN sans attendre seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('assistant.utiliser', 'Utiliser l’assistant',
     'Poser des questions à l’assistant et lui faire préparer des actions, dans la limite de ses autres permissions.',
     'assistant', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."code" = 'assistant.utiliser'
ON CONFLICT DO NOTHING;
