import { CategorieNotification } from '../../generated/prisma/client.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { libelleDe } from './notification.extension.js';
import { REGISTRE_NOTIFICATIONS, rendre } from './notification.registry.js';
import { NotificationService } from './notification.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

function clientFactice(detenteurs: number[]) {
  return {
    utilisateur: {
      findMany: vi.fn().mockResolvedValue(detenteurs.map((id) => ({ id }))),
      findUnique: vi.fn().mockResolvedValue({ nom: 'Rasoa' }),
    },
    notification: { create: vi.fn().mockResolvedValue({ id: 1n }) },
  };
}

const service = (client: ReturnType<typeof clientFactice>) =>
  new NotificationService(client as unknown as PrismaService);

describe('registre des notifications', () => {
  it('ne référence que des modèles Prisma existants', () => {
    const modeles = new Set<string>(Object.values(Prisma.ModelName));
    for (const [type, def] of Object.entries(REGISTRE_NOTIFICATIONS)) {
      expect(modeles.has(def.modele), type).toBe(true);
    }
  });

  it('rend les gabarits sans échapper le texte', () => {
    expect(rendre('{{acteur}} a modifié « {{libelle}} »', { acteur: 'Rasoa', libelle: 'L’agent <A>' }))
      .toBe('Rasoa a modifié « L’agent <A> »');
  });

  it('rend les parties conditionnelles', () => {
    const def = REGISTRE_NOTIFICATIONS.SUPPRESSION_REJETEE;
    expect(rendre(def.message, { acteur: 'A', libelle: 'X' })).toBe('A a rejeté la suppression de « X ».');
    expect(rendre(def.message, { acteur: 'A', libelle: 'X', commentaire: 'doublon' }))
      .toBe('A a rejeté la suppression de « X » : doublon.');
  });
});

describe('NotificationService.enregistrer', () => {
  it('notifie les détenteurs de la permission sauf l’auteur', async () => {
    const client = clientFactice([1, 2, 3]);
    await service(client).enregistrer({
      type: 'AGENT_CREE',
      acteurId: 2,
      ressourceId: '42',
      libelle: 'RAKOTO Jean',
    });

    const { data } = client.notification.create.mock.calls[0][0];
    expect(data.categorie).toBe(CategorieNotification.PERMISSION);
    expect(data.permissionCible).toBe('notifications.personnel');
    expect(data.destinataires.createMany.data).toEqual([
      { utilisateurId: 1 },
      { utilisateurId: 3 },
    ]);
    expect(data.titre).toBe('Ajout d’un agent');
    expect(data.message).toBe('Rasoa a ajouté un agent « RAKOTO Jean ».');
    expect(data.cliquable).toBe(true);
    expect(data.ressourceId).toBe('42');
  });

  it('notifie seulement les cibles nommées pour une notification ciblée', async () => {
    const client = clientFactice([9]);
    await service(client).enregistrer({
      type: 'SUPPRESSION_REJETEE',
      acteurId: 1,
      ressourceId: '7',
      libelle: 'Agent 42',
      cibles: [5],
    });

    expect(client.utilisateur.findMany).not.toHaveBeenCalled();
    const { data } = client.notification.create.mock.calls[0][0];
    expect(data.destinataires.createMany.data).toEqual([{ utilisateurId: 5 }]);
    expect(data.cliquable).toBe(true);
  });

  it('rend non cliquable une suppression approuvée', async () => {
    const client = clientFactice([]);
    await service(client).enregistrer({
      type: 'SUPPRESSION_APPROUVEE',
      acteurId: 1,
      ressourceId: '7',
      cibles: [5],
    });
    expect(client.notification.create.mock.calls[0][0].data.cliquable).toBe(false);
  });

  it('n’écrit rien sans destinataire', async () => {
    const client = clientFactice([4]);
    const id = await service(client).enregistrer({ type: 'AGENT_MODIFIE', acteurId: 4, ressourceId: '1' });
    expect(id).toBeNull();
    expect(client.notification.create).not.toHaveBeenCalled();
  });

  it('refuse un type inconnu', async () => {
    await expect(service(clientFactice([1])).enregistrer({ type: 'INCONNU' })).rejects.toThrow(
      'Type de notification inconnu',
    );
  });
});

describe('libelleDe', () => {
  it('prend le premier champ lisible, sinon le numéro', () => {
    expect(libelleDe({ modele: 'Role', operation: 'create', identifiant: '3', ligne: { code: 'ADMIN', nom: 'Administrateur' } }))
      .toBe('Administrateur');
    expect(libelleDe({ modele: 'Agent', operation: 'create', identifiant: '42', ligne: {} })).toBe('n° 42');
  });
});
