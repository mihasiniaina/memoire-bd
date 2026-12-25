-- Demande à compléter, ou complétée, affichée dans la conversation.
ALTER TABLE "assistant"."messages" ADD COLUMN "complement" JSONB;
