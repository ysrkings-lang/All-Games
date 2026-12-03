import {z} from 'zod';
import {ENTRY_TIERS} from './policy';
export const operation=z.discriminatedUnion('action',[
 z.object({action:z.enum(['fund','return','bonus_to_game']),amount:z.number().int().min(1).max(1000000)}),
 z.object({action:z.literal('grant'),user_id:z.string().uuid(),amount:z.number().int().min(1).max(1000000),reason:z.string().trim().min(5).max(200)}),
 z.object({action:z.literal('tier'),chips:z.number().refine(n=>ENTRY_TIERS.some(t=>t===n)),active:z.boolean()}),
]);
export const pageSchema=z.object({page:z.number().int().min(0).max(100000),userId:z.string().uuid().optional(),from:z.string().datetime().optional(),to:z.string().datetime().optional()});
export type WalletOperation=z.infer<typeof operation>;
