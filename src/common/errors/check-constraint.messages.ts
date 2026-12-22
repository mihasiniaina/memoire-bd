/** Messages lisibles associés aux contraintes CHECK SQL, indexés par nom de contrainte. */
export const CHECK_CONSTRAINT_MESSAGES: Record<string, string> = {
  chk_agent_affectation:
    'Un agent en activité doit avoir une structure et une fonction. Un agent retraité ne doit avoir ni structure ni fonction.',
  chk_prestataire_convention:
    'La date de fin de la convention doit être postérieure à sa date de début.',
};
