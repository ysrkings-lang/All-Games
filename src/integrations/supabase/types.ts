export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ad_claims: {
        Row: {
          coins: number
          created_at: string
          id: string
          provider_reference: string
          user_id: string
        }
        Insert: {
          coins: number
          created_at?: string
          id?: string
          provider_reference: string
          user_id: string
        }
        Update: {
          coins?: number
          created_at?: string
          id?: string
          provider_reference?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_audit: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          details: Json
          id: string
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          details?: Json
          id?: string
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          details?: Json
          id?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          ad_coins: number
          ad_daily_limit: number
          bot_wait_seconds: number
          id: number
          result_seconds: number
        }
        Insert: {
          ad_coins?: number
          ad_daily_limit?: number
          bot_wait_seconds?: number
          id?: number
          result_seconds?: number
        }
        Update: {
          ad_coins?: number
          ad_daily_limit?: number
          bot_wait_seconds?: number
          id?: number
          result_seconds?: number
        }
        Relationships: []
      }
      coin_ledger: {
        Row: {
          amount: number
          created_at: string
          id: string
          reason: string
          reference: string | null
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          reason: string
          reference?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          reason?: string
          reference?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_packs: {
        Row: {
          active: boolean
          coins: number
          id: string
          label: string
          offer: string
          price_paise: number
        }
        Insert: {
          active?: boolean
          coins: number
          id?: string
          label: string
          offer?: string
          price_paise: number
        }
        Update: {
          active?: boolean
          coins?: number
          id?: string
          label?: string
          offer?: string
          price_paise?: number
        }
        Relationships: []
      }
      deal_score_history: {
        Row: {
          alias: string
          mode: number
          recorded_at: string
          room_id: string
          round: number
          score: number
          total_points: number
          user_id: string
          winner: boolean
          wins: number
        }
        Insert: {
          alias: string
          mode: number
          recorded_at?: string
          room_id: string
          round: number
          score: number
          total_points: number
          user_id: string
          winner: boolean
          wins: number
        }
        Update: {
          alias?: string
          mode?: number
          recorded_at?: string
          room_id?: string
          round?: number
          score?: number
          total_points?: number
          user_id?: string
          winner?: boolean
          wins?: number
        }
        Relationships: [
          {
            foreignKeyName: "deal_score_history_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_score_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_result_statements: {
        Row: {
          alias: string
          coin_movement: number
          completed_at: string
          duration_seconds: number
          mode: number
          player_count: number
          position: number
          result: string
          room_id: string
          total_points: number
          user_id: string
          wins: number
        }
        Insert: {
          alias: string
          coin_movement?: number
          completed_at?: string
          duration_seconds: number
          mode: number
          player_count: number
          position: number
          result: string
          room_id: string
          total_points: number
          user_id: string
          wins: number
        }
        Update: {
          alias?: string
          coin_movement?: number
          completed_at?: string
          duration_seconds?: number
          mode?: number
          player_count?: number
          position?: number
          result?: string
          room_id?: string
          total_points?: number
          user_id?: string
          wins?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_result_statements_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_result_statements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_state: {
        Row: {
          room_id: string
          state: Json
          updated_at: string
          version: number
        }
        Insert: {
          room_id: string
          state: Json
          updated_at?: string
          version?: number
        }
        Update: {
          room_id?: string
          state?: Json
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_state_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_requests: {
        Row: {
          amount_paise: number
          coins: number
          created_at: string
          id: string
          method: string | null
          pack_id: string | null
          payment_reference: string | null
          provider_id: string | null
          status: string
          user_id: string
          verified_at: string | null
        }
        Insert: {
          amount_paise: number
          coins: number
          created_at?: string
          id?: string
          method?: string | null
          pack_id?: string | null
          payment_reference?: string | null
          provider_id?: string | null
          status?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          amount_paise?: number
          coins?: number
          created_at?: string
          id?: string
          method?: string | null
          pack_id?: string | null
          payment_reference?: string | null
          provider_id?: string | null
          status?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_requests_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "coin_packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_settings: {
        Row: {
          id: number
          payee_name: string
          qr_url: string | null
          updated_at: string
          upi_id: string
        }
        Insert: {
          id?: number
          payee_name?: string
          qr_url?: string | null
          updated_at?: string
          upi_id?: string
        }
        Update: {
          id?: number
          payee_name?: string
          qr_url?: string | null
          updated_at?: string
          upi_id?: string
        }
        Relationships: []
      }
      payout_details: {
        Row: {
          account_number: string
          holder_name: string
          ifsc: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_number: string
          holder_name: string
          ifsc: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_number?: string
          holder_name?: string
          ifsc?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_details_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_aliases: {
        Row: {
          alias: string
          user_id: string
        }
        Insert: {
          alias?: string
          user_id: string
        }
        Update: {
          alias?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_aliases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_reports: {
        Row: {
          body: string
          created_at: string
          id: string
          kind: string
          resolution: string | null
          room_id: string | null
          status: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          kind: string
          resolution?: string | null
          room_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          kind?: string
          resolution?: string | null
          room_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_reports_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_restrictions: {
        Row: {
          admin_id: string
          reason: string
          suspended: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_id: string
          reason: string
          suspended?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_id?: string
          reason?: string
          suspended?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_restrictions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_session_history: {
        Row: {
          ended_at: string | null
          last_seen_at: string
          room_id: string
          started_at: string
          user_id: string
        }
        Insert: {
          ended_at?: string | null
          last_seen_at?: string
          room_id: string
          started_at?: string
          user_id: string
        }
        Update: {
          ended_at?: string | null
          last_seen_at?: string
          room_id?: string
          started_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_session_history_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_session_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_session_limits: {
        Row: {
          break_until: string | null
          daily_minutes: number
          reminder_minutes: number
          user_id: string
        }
        Insert: {
          break_until?: string | null
          daily_minutes?: number
          reminder_minutes?: number
          user_id: string
        }
        Update: {
          break_until?: string | null
          daily_minutes?: number
          reminder_minutes?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_session_limits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          referral_code: string
          username: string | null
        }
        Insert: {
          created_at?: string
          display_name?: string
          id: string
          referral_code?: string
          username?: string | null
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          referral_code?: string
          username?: string | null
        }
        Relationships: []
      }
      referrals: {
        Row: {
          created_at: string
          earned_at: string | null
          friend_id: string
          referrer_id: string
          reward_paise: number
          status: string
          transfer_reference: string | null
        }
        Insert: {
          created_at?: string
          earned_at?: string | null
          friend_id: string
          referrer_id: string
          reward_paise?: number
          status?: string
          transfer_reference?: string | null
        }
        Update: {
          created_at?: string
          earned_at?: string | null
          friend_id?: string
          referrer_id?: string
          reward_paise?: number
          status?: string
          transfer_reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referrals_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      room_messages: {
        Row: {
          body: string
          created_at: string
          display_name: string
          id: string
          room_id: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          display_name: string
          id?: string
          room_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          display_name?: string
          id?: string
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_messages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_players: {
        Row: {
          display_name: string
          room_id: string
          seat: number
          user_id: string
        }
        Insert: {
          display_name: string
          room_id: string
          seat: number
          user_id: string
        }
        Update: {
          display_name?: string
          room_id?: string
          seat?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_players_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_players_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rooms: {
        Row: {
          capacity: number
          code: string
          created_at: string
          host_id: string
          id: string
          kind: string
          match_coins: number
          mode: number
          status: string
          turn_seconds: number
          version: number
        }
        Insert: {
          capacity?: number
          code?: string
          created_at?: string
          host_id: string
          id?: string
          kind: string
          match_coins?: number
          mode?: number
          status?: string
          turn_seconds?: number
          version?: number
        }
        Update: {
          capacity?: number
          code?: string
          created_at?: string
          host_id?: string
          id?: string
          kind?: string
          match_coins?: number
          mode?: number
          status?: string
          turn_seconds?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "rooms_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      social_tournaments: {
        Row: {
          capacity: number
          created_at: string
          host_id: string
          id: string
          status: string
          title: string
          winner_id: string | null
        }
        Insert: {
          capacity?: number
          created_at?: string
          host_id: string
          id?: string
          status?: string
          title: string
          winner_id?: string | null
        }
        Update: {
          capacity?: number
          created_at?: string
          host_id?: string
          id?: string
          status?: string
          title?: string
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_tournaments_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_tournaments_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_entries: {
        Row: {
          alias: string
          seed: number
          status: string
          tournament_id: string
          user_id: string
        }
        Insert: {
          alias: string
          seed: number
          status?: string
          tournament_id: string
          user_id: string
        }
        Update: {
          alias?: string
          seed?: number
          status?: string
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_entries_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "social_tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_matches: {
        Row: {
          player_a: string | null
          player_b: string | null
          room_id: string
          round: number
          slot: number
          tournament_id: string
          winner_id: string | null
        }
        Insert: {
          player_a?: string | null
          player_b?: string | null
          room_id: string
          round: number
          slot: number
          tournament_id: string
          winner_id?: string | null
        }
        Update: {
          player_a?: string | null
          player_b?: string | null
          room_id?: string
          round?: number
          slot?: number
          tournament_id?: string
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tournament_matches_player_a_fkey"
            columns: ["player_a"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_matches_player_b_fkey"
            columns: ["player_b"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_matches_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_matches_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "social_tournaments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_matches_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallets: {
        Row: {
          coins: number
          user_id: string
        }
        Insert: {
          coins?: number
          user_id: string
        }
        Update: {
          coins?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_coins: {
        Args: {
          actor: string
          delta: number
          note: string
          ref: string
          target: string
        }
        Returns: number
      }
      charge_table_coins: {
        Args: { amount: number; note: string; ref: string; uid: string }
        Returns: number
      }
      commit_rummy_state: {
        Args: {
          expected: number
          payload: Json
          rid: string
          room_status: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_room_member: { Args: { r: string; u: string }; Returns: boolean }
      join_coin_table: {
        Args: {
          coins: number
          deal_mode: number
          room_code: string
          room_kind: string
          seats: number
          uid: string
        }
        Returns: string
      }
      join_rummy_room: {
        Args: {
          deal_mode: number
          room_code: string
          room_kind: string
          seats: number
          uid: string
        }
        Returns: string
      }
      join_social_table: {
        Args: {
          coins: number
          deal_mode: number
          room_code: string
          room_kind: string
          seats: number
          speed: number
          uid: string
        }
        Returns: string
      }
      manage_social_operations: {
        Args: { actor: string; payload: Json }
        Returns: undefined
      }
      resolve_player_report: {
        Args: { actor: string; note: string; rid: string }
        Returns: undefined
      }
      settle_table_coins: {
        Args: {
          amount: number
          extra_losers: number
          losers: string[]
          rid: string
          winner: string
        }
        Returns: undefined
      }
      tournament_action: {
        Args: { payload: Json; uid: string }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
