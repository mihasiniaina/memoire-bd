import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DownloadAttestationUseCase } from './attestation.download.js';
import { StatutAttestation } from '../types/attestation.types.js';

function setup(
  attestation: Record<string, unknown>,
  pdf: Buffer | null = Buffer.from('%PDF'),
) {
  const repository = { findById: vi.fn().mockResolvedValue(attestation) };
  const storage = { readPdf: vi.fn().mockResolvedValue(pdf) };
  const useCase = new DownloadAttestationUseCase(
    repository as never,
    storage as never,
  );
  return { useCase, storage };
}

const validated = {
  statut: StatutAttestation.VALIDEE,
  attestationPath: 'attestations/7.pdf',
  datePEC: new Date('2026-11-03'),
};

describe('DownloadAttestationUseCase', () => {
  it('returns the PDF and its reference for a validated attestation', async () => {
    const { useCase, storage } = setup(validated);
    const result = await useCase.execute(7);
    expect(storage.readPdf).toHaveBeenCalledWith('attestations/7.pdf');
    expect(result.reference).toBe('2026-007');
    expect(result.pdf.toString()).toBe('%PDF');
  });

  it.each([StatutAttestation.EN_ATTENTE, StatutAttestation.REFUSEE])(
    'refuses an attestation %s',
    async (statut) => {
      const { useCase, storage } = setup({ ...validated, statut });
      await expect(useCase.execute(7)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(storage.readPdf).not.toHaveBeenCalled();
    },
  );

  it('fails when the PDF file is missing', async () => {
    const { useCase } = setup(validated, null);
    await expect(useCase.execute(7)).rejects.toBeInstanceOf(NotFoundException);
  });
});
