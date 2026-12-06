-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "securite";

-- CreateEnum
CREATE TYPE "securite"."type_groupe" AS ENUM ('poste', 'service', 'direction', 'agence', 'autre');

-- CreateEnum
CREATE TYPE "securite"."statut_invitation" AS ENUM ('en_attente', 'envoyee', 'acceptee', 'expiree', 'annulee', 'echec');

-- AlterTable
ALTER TABLE "utilisateur"."utilisateur" DROP COLUMN "mot_de_passe",
DROP COLUMN "username",
ADD COLUMN     "actif" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "keycloak_id" UUID,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "role" SET DEFAULT 'operateur';

-- CreateTable
CREATE TABLE "securite"."roles" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "nom" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "role_facturation" "utilisateur"."role_utilisateur",
    "est_systeme" BOOLEAN NOT NULL DEFAULT false,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "securite"."permissions" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(150) NOT NULL,
    "nom" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "module" VARCHAR(50) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "securite"."role_permissions" (
    "role_id" INTEGER NOT NULL,
    "permission_id" INTEGER NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "securite"."utilisateur_roles" (
    "utilisateur_id" INTEGER NOT NULL,
    "role_id" INTEGER NOT NULL,
    "attribue_le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "utilisateur_roles_pkey" PRIMARY KEY ("utilisateur_id","role_id")
);

-- CreateTable
CREATE TABLE "securite"."groupes" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "nom" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "type" "securite"."type_groupe" NOT NULL DEFAULT 'autre',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groupes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "securite"."groupe_membres" (
    "groupe_id" INTEGER NOT NULL,
    "utilisateur_id" INTEGER NOT NULL,
    "ajoute_le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groupe_membres_pkey" PRIMARY KEY ("groupe_id","utilisateur_id")
);

-- CreateTable
CREATE TABLE "securite"."groupe_roles" (
    "groupe_id" INTEGER NOT NULL,
    "role_id" INTEGER NOT NULL,
    "attribue_le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groupe_roles_pkey" PRIMARY KEY ("groupe_id","role_id")
);

-- CreateTable
CREATE TABLE "securite"."invitations" (
    "id" SERIAL NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "keycloak_id" UUID,
    "statut" "securite"."statut_invitation" NOT NULL DEFAULT 'en_attente',
    "expire_le" TIMESTAMP(3) NOT NULL,
    "envoyee_le" TIMESTAMP(3),
    "acceptee_le" TIMESTAMP(3),
    "derniere_erreur" TEXT,
    "utilisateur_id" INTEGER,
    "creee_par_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "securite"."sessions" (
    "id" VARCHAR(64) NOT NULL,
    "keycloak_sub" VARCHAR(255) NOT NULL,
    "access_token_chiffre" TEXT NOT NULL,
    "refresh_token_chiffre" TEXT NOT NULL,
    "id_token_chiffre" TEXT,
    "csrf_token_chiffre" TEXT NOT NULL,
    "access_expire_le" TIMESTAMP(3) NOT NULL,
    "refresh_expire_le" TIMESTAMP(3),
    "inactivite_expire_le" TIMESTAMP(3) NOT NULL,
    "expiration_absolue" TIMESTAMP(3) NOT NULL,
    "revoquee_le" TIMESTAMP(3),
    "derniere_activite_le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "utilisateur_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "securite"."roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "securite"."permissions"("code");

-- CreateIndex
CREATE INDEX "permissions_module_idx" ON "securite"."permissions"("module");

-- CreateIndex
CREATE INDEX "utilisateur_roles_role_id_idx" ON "securite"."utilisateur_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "groupes_code_key" ON "securite"."groupes"("code");

-- CreateIndex
CREATE INDEX "groupes_type_idx" ON "securite"."groupes"("type");

-- CreateIndex
CREATE INDEX "groupe_membres_utilisateur_id_idx" ON "securite"."groupe_membres"("utilisateur_id");

-- CreateIndex
CREATE INDEX "groupe_roles_role_id_idx" ON "securite"."groupe_roles"("role_id");

-- CreateIndex
CREATE INDEX "invitations_email_idx" ON "securite"."invitations"("email");

-- CreateIndex
CREATE INDEX "invitations_statut_idx" ON "securite"."invitations"("statut");

-- CreateIndex
CREATE INDEX "invitations_utilisateur_id_idx" ON "securite"."invitations"("utilisateur_id");

-- CreateIndex
CREATE INDEX "sessions_utilisateur_id_idx" ON "securite"."sessions"("utilisateur_id");

-- CreateIndex
CREATE INDEX "sessions_inactivite_expire_le_idx" ON "securite"."sessions"("inactivite_expire_le");

-- CreateIndex
CREATE UNIQUE INDEX "utilisateur_keycloak_id_key" ON "utilisateur"."utilisateur"("keycloak_id");

-- AddForeignKey
ALTER TABLE "securite"."role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "securite"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "securite"."permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."utilisateur_roles" ADD CONSTRAINT "utilisateur_roles_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."utilisateur_roles" ADD CONSTRAINT "utilisateur_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "securite"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."groupe_membres" ADD CONSTRAINT "groupe_membres_groupe_id_fkey" FOREIGN KEY ("groupe_id") REFERENCES "securite"."groupes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."groupe_membres" ADD CONSTRAINT "groupe_membres_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."groupe_roles" ADD CONSTRAINT "groupe_roles_groupe_id_fkey" FOREIGN KEY ("groupe_id") REFERENCES "securite"."groupes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."groupe_roles" ADD CONSTRAINT "groupe_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "securite"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."invitations" ADD CONSTRAINT "invitations_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."invitations" ADD CONSTRAINT "invitations_creee_par_id_fkey" FOREIGN KEY ("creee_par_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "securite"."sessions" ADD CONSTRAINT "sessions_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

