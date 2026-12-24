/** Messages lisibles associés aux contraintes CHECK SQL, indexés par nom de contrainte. */
export const CHECK_CONSTRAINT_MESSAGES: Record<string, string> = {
  chk_agent_affectation:
    'Un agent en activité doit avoir une structure et une fonction. Un agent retraité ne doit avoir ni structure ni fonction.',
  chk_prestataire_convention:
    'La date de fin de la convention doit être postérieure à sa date de début.',
  chk_lieu_nom:
    'Le nom du lieu est obligatoire, sans espaces au début ni à la fin, et ne doit pas dépasser 100 caractères.',
  chk_categorie_prestataire_nom:
    'Le nom de la catégorie est obligatoire, sans espaces au début ni à la fin, et ne doit pas dépasser 100 caractères.',
  chk_prestation_nom:
    'Le nom de la prestation est obligatoire, sans espaces au début ni à la fin.',
  chk_prestation_cle: 'Le nom de la prestation doit contenir au moins une lettre ou un chiffre.',
  chk_attestation_refus:
    'Une date, un motif ou une explication de refus ne peut être enregistré que pour une attestation refusée.',
  chk_attestation_validite:
    'Seule une attestation validée peut avoir une date d’expiration ou d’utilisation.',
  chk_attestation_utilisation:
    'La date d’utilisation ne peut pas être antérieure à la validation.',
  chk_motif_refus_libelle: 'Le motif de refus est obligatoire.',
  chk_motif_refus_cle: 'Le motif de refus doit contenir au moins une lettre ou un chiffre.',
};
