import { z } from 'zod';
import { PRICE_MAX, SERVICE_MAX } from './scoring.ts';
import { FAMILY_MAX, PRICE_LIMIT } from './visit.ts';

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().min(1).max(max);

export const plateSchema = z.object({
  id,
  name: z.string().trim().max(120),
  /** Solo en principales individuales: a quién pertenece el plato. */
  dinerId: id.optional(),
  scores: z.record(id, z.number().min(0).max(10)),
  skipped: z.array(id).max(50),
  /** Qué tipo de plato es, solo si alguien lo ha elegido a mano (`TYPES` en `src/families.ts`). No se comprueba que siga en la lista: lo que ya no está es como si no se hubiera elegido. */
  family: text(FAMILY_MAX).optional(),
});

export const visitSchema = z
  .object({
    id,
    restaurant: text(120),
    category: text(40),
    city: text(80),
    country: text(80),
    /** Hasta el año 2100: con una fecha imposible no se podría enseñar la visita. */
    visitedAt: z.number().int().positive().max(Date.UTC(2100, 0)),
    diners: z.array(id).min(1).max(50),
    mainShared: z.boolean(),
    starters: z.array(plateSchema).max(40),
    mains: z.array(plateSchema).min(1).max(50),
    desserts: z.array(plateSchema).max(40),
    adjustments: z.record(id, z.object({
      service: z.number().min(-SERVICE_MAX).max(SERVICE_MAX),
      price: z.number().min(-PRICE_MAX).max(PRICE_MAX),
    })),
    pricePerPerson: z.number().nonnegative().max(PRICE_LIMIT).nullable(),
    note: z.string().trim().max(4000),
  })
  .superRefine((v, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const table = new Set(v.diners);
    if (table.size !== v.diners.length) fail('Hay comensales repetidos');
    if (v.mainShared) {
      if (v.mains.some((m) => m.dinerId)) fail('Un principal compartido no puede tener dueño');
    } else {
      const owners = new Set(v.mains.map((m) => m.dinerId));
      if (v.mains.length !== table.size || owners.size !== table.size || v.mains.some((m) => !m.dinerId || !table.has(m.dinerId)))
        fail('Cada comensal necesita su principal');
    }
  });

export type Plate = z.infer<typeof plateSchema>;
export type VisitInput = z.infer<typeof visitSchema>;

export interface Visit extends VisitInput {
  score: number | null;
  version: number;
  createdBy: string | null;
  canEdit: boolean;
}
export interface Person { id: string; name: string; linked: boolean; isMe: boolean; active: boolean }
export type Role = 'owner' | 'member' | 'founder' | 'guest';
/** `alone`: nadie más es miembro, así que se borra con su cuenta. `shared`: alguien más lo administra, así que puede salir. */
export interface GroupSummary { id: string; name: string; isPublic: boolean; role: Role; alone?: boolean; shared?: boolean }
export interface GroupData { group: GroupSummary; people: Person[]; visits: Visit[] }
export interface Me { user: { id: string; name: string; email: string } | null; groups: GroupSummary[]; devLogin: boolean }
export interface InviteInfo { groupName: string; isPublic: boolean; person: string | null; claimable: { id: string; name: string }[]; alreadyMember: boolean; groupId: string; /** Ya es miembro y con ella pasa a administrar. */ promotes?: boolean; /** La invitación de administrar es de otro comensal: no le vale. */ foreign?: boolean }
