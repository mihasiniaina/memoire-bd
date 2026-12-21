/** Messages lisibles associés aux contraintes CHECK SQL, indexés par nom de contrainte. */
export const CHECK_CONSTRAINT_MESSAGES: Record<string, string> = {
  chk_agent_affectation:
    'An active agent must be assigned to an organizational structure and have a job function. A retired agent must not be assigned to an organizational structure or have a job function.',
  chk_prestataire_convention:
    'The end date of the agreement must be later than its start date.',
};
