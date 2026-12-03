import type { Json } from '@/integrations/supabase/types';
// Row shapes of the chip-wallet tables (newer than the generated database types, so they are written out here).
export interface MovementRow { id: string; user_id: string; pocket: 'main' | 'game' | 'bonus' | 'reserved'; amount: number; balance_before: number; balance_after: number; kind: string; reference: string; room_id: string | null; created_at: string }
export interface SessionRow { room_id: string; entry_chips: number; status: 'reserved' | 'playing' | 'settled' | 'cancelled'; allocation_percent: number; pool: number; allocation: number; human_prize: number; computer_prize: number; settlement_reference: string | null; completed_at: string | null; created_at: string }
export interface ScoreRow { room_id: string; result: string; total_points: number; position: number }
export interface InternalRow { id: string; room_id: string; kind: 'allocation' | 'computer_prize'; amount: number; settlement_reference: string; created_at: string }
export interface TierRow { chips: number; active: boolean }
export interface WalletRow { user_id: string; game_coins: number; bonus_coins: number; reserved_coins: number }
export interface AuditRow { id: string; action: string; created_at: string; details: Json }
export type ChipSessionData = SessionRow & { quote: { pool: number; allocation: number; prize: number }; startsAt: number };
