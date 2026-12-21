-- CreateEnum
CREATE TYPE "notification"."niveau_notification" AS ENUM ('information', 'action_requise', 'reponse', 'critique');

-- AddColumn : valeur provisoire, le temps de classer les lignes existantes.
ALTER TABLE "notification"."notifications"
  ADD COLUMN "niveau" "notification"."niveau_notification" NOT NULL DEFAULT 'information';

-- Backfill : même règle que le registre, déduite de l'action.
UPDATE "notification"."notifications"
SET "niveau" = CASE "action"
  WHEN 'demande_attestation'   THEN 'action_requise'::"notification"."niveau_notification"
  WHEN 'decision_attestation'  THEN 'reponse'::"notification"."niveau_notification"
  WHEN 'suppression_approuvee' THEN 'reponse'::"notification"."niveau_notification"
  WHEN 'suppression_rejetee'   THEN 'reponse'::"notification"."niveau_notification"
  WHEN 'suppression_annulee'   THEN 'reponse'::"notification"."niveau_notification"
  WHEN 'demande_suppression'   THEN 'critique'::"notification"."niveau_notification"
  WHEN 'suppression'           THEN 'critique'::"notification"."niveau_notification"
  ELSE 'information'::"notification"."niveau_notification"
END;

-- Le registre fournit désormais toujours le niveau.
ALTER TABLE "notification"."notifications" ALTER COLUMN "niveau" DROP DEFAULT;
