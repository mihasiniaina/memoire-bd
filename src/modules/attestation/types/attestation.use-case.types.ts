import {
  CreateAttestation,
  UpdatePartialAttestation,
} from './attestation.types.js';

export type CreateAttestationUseCaseType = Omit<
  CreateAttestation,
  'attestationPath' | 'naturePrestation'
>;
export type UpdateAttestationUseCaseType = Omit<
  UpdatePartialAttestation,
  'attestationPath' | 'naturePrestation'
>;
