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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      attendance: {
        Row: {
          id: string
          joined_at: string
          left_at: string | null
          registration_id: string
          watch_seconds: number
        }
        Insert: {
          id?: string
          joined_at?: string
          left_at?: string | null
          registration_id: string
          watch_seconds?: number
        }
        Update: {
          id?: string
          joined_at?: string
          left_at?: string | null
          registration_id?: string
          watch_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          body: string
          created_at: string
          display_name: string
          id: number
          user_id: string | null
          webinar_id: string
        }
        Insert: {
          body: string
          created_at?: string
          display_name: string
          id?: number
          user_id?: string | null
          webinar_id: string
        }
        Update: {
          body?: string
          created_at?: string
          display_name?: string
          id?: number
          user_id?: string | null
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      email_jobs: {
        Row: {
          attempts: number
          created_at: string
          error: string | null
          id: string
          kind: string
          occurrence_id: string | null
          preview_html: string | null
          preview_subject: string | null
          registration_id: string
          send_at: string
          sent_at: string | null
          to_email: string | null
          to_name: string | null
          webinar_id: string | null
        }
        Insert: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          occurrence_id?: string | null
          preview_html?: string | null
          preview_subject?: string | null
          registration_id: string
          send_at: string
          sent_at?: string | null
          to_email?: string | null
          to_name?: string | null
          webinar_id?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          occurrence_id?: string | null
          preview_html?: string | null
          preview_subject?: string | null
          registration_id?: string
          send_at?: string
          sent_at?: string | null
          to_email?: string | null
          to_name?: string | null
          webinar_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_jobs_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          auto_enqueue: boolean
          body: string
          enabled: boolean
          is_locked: boolean
          kind: string
          label: string | null
          offset_seconds: number
          sort_order: number
          subject: string
          trigger: string
          updated_at: string
        }
        Insert: {
          auto_enqueue?: boolean
          body: string
          enabled?: boolean
          is_locked?: boolean
          kind: string
          label?: string | null
          offset_seconds?: number
          sort_order?: number
          subject: string
          trigger?: string
          updated_at?: string
        }
        Update: {
          auto_enqueue?: boolean
          body?: string
          enabled?: boolean
          is_locked?: boolean
          kind?: string
          label?: string | null
          offset_seconds?: number
          sort_order?: number
          subject?: string
          trigger?: string
          updated_at?: string
        }
        Relationships: []
      }
      offers: {
        Row: {
          created_at: string
          hide_at_seconds: number | null
          id: string
          price_cents: number | null
          show_at_seconds: number | null
          title: string
          url: string
          webinar_id: string
        }
        Insert: {
          created_at?: string
          hide_at_seconds?: number | null
          id?: string
          price_cents?: number | null
          show_at_seconds?: number | null
          title: string
          url: string
          webinar_id: string
        }
        Update: {
          created_at?: string
          hide_at_seconds?: number | null
          id?: string
          price_cents?: number | null
          show_at_seconds?: number | null
          title?: string
          url?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          option_index: number
          poll_id: string
          registration_id: string
        }
        Insert: {
          created_at?: string
          option_index: number
          poll_id: string
          registration_id: string
        }
        Update: {
          created_at?: string
          option_index?: number
          poll_id?: string
          registration_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          closed_at: string | null
          created_at: string
          id: string
          opened_at: string | null
          options: Json
          question: string
          webinar_id: string
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          id?: string
          opened_at?: string | null
          options: Json
          question: string
          webinar_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          id?: string
          opened_at?: string | null
          options?: Json
          question?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "polls_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      presenters: {
        Row: {
          role: string
          user_id: string
          webinar_id: string
        }
        Insert: {
          role?: string
          user_id: string
          webinar_id: string
        }
        Update: {
          role?: string
          user_id?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "presenters_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      questions: {
        Row: {
          answered_at: string | null
          body: string
          created_at: string
          id: string
          registration_id: string | null
          upvotes: number
          webinar_id: string
        }
        Insert: {
          answered_at?: string | null
          body: string
          created_at?: string
          id?: string
          registration_id?: string | null
          upvotes?: number
          webinar_id: string
        }
        Update: {
          answered_at?: string | null
          body?: string
          created_at?: string
          id?: string
          registration_id?: string | null
          upvotes?: number
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "questions_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      registrations: {
        Row: {
          email: string
          id: string
          join_token: string
          name: string | null
          occurrence_id: string | null
          registered_at: string
          user_id: string | null
          webinar_id: string
        }
        Insert: {
          email: string
          id?: string
          join_token?: string
          name?: string | null
          occurrence_id?: string | null
          registered_at?: string
          user_id?: string | null
          webinar_id: string
        }
        Update: {
          email?: string
          id?: string
          join_token?: string
          name?: string | null
          occurrence_id?: string | null
          registered_at?: string
          user_id?: string | null
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "registrations_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "webinar_occurrences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      webinar_occurrences: {
        Row: {
          created_at: string
          ends_at: string
          id: string
          live_started_at: string | null
          starts_at: string
          status: string
          webinar_id: string
        }
        Insert: {
          created_at?: string
          ends_at: string
          id?: string
          live_started_at?: string | null
          starts_at: string
          status?: string
          webinar_id: string
        }
        Update: {
          created_at?: string
          ends_at?: string
          id?: string
          live_started_at?: string | null
          starts_at?: string
          status?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webinar_occurrences_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      webinars: {
        Row: {
          cover_url: string | null
          created_at: string
          description: string | null
          duration_min: number
          host_id: string
          id: string
          is_automated: boolean
          kind: Database["public"]["Enums"]["webinar_kind"]
          live_started_at: string | null
          livekit_room: string | null
          recording_url: string | null
          recurrence: Json | null
          scheduled_at: string
          slug: string
          status: Database["public"]["Enums"]["webinar_status"]
          timezone: string
          title: string
          updated_at: string
          youtube_url: string | null
        }
        Insert: {
          cover_url?: string | null
          created_at?: string
          description?: string | null
          duration_min?: number
          host_id: string
          id?: string
          is_automated?: boolean
          kind?: Database["public"]["Enums"]["webinar_kind"]
          live_started_at?: string | null
          livekit_room?: string | null
          recording_url?: string | null
          recurrence?: Json | null
          scheduled_at: string
          slug: string
          status?: Database["public"]["Enums"]["webinar_status"]
          timezone?: string
          title: string
          updated_at?: string
          youtube_url?: string | null
        }
        Update: {
          cover_url?: string | null
          created_at?: string
          description?: string | null
          duration_min?: number
          host_id?: string
          id?: string
          is_automated?: boolean
          kind?: Database["public"]["Enums"]["webinar_kind"]
          live_started_at?: string | null
          livekit_room?: string | null
          recording_url?: string | null
          recurrence?: Json | null
          scheduled_at?: string
          slug?: string
          status?: Database["public"]["Enums"]["webinar_status"]
          timezone?: string
          title?: string
          updated_at?: string
          youtube_url?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      end_finished_occurrences: { Args: never; Returns: number }
      enqueue_registration_emails: {
        Args: { _registration_id: string }
        Returns: undefined
      }
      generate_webinar_occurrences: {
        Args: { _webinar_id: string }
        Returns: number
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      mark_email_job: {
        Args: { _error?: string; _id: string; _ok: boolean }
        Returns: undefined
      }
      pop_due_email_jobs: {
        Args: { _limit?: number }
        Returns: {
          id: string
          kind: string
          occurrence_id: string
          registration_id: string
          to_email: string
          to_name: string
          webinar_id: string
        }[]
      }
      register_for_webinar:
        | {
            Args: { _email: string; _name?: string; _webinar_id: string }
            Returns: {
              join_token: string
              registration_id: string
            }[]
          }
        | {
            Args: {
              _email: string
              _name?: string
              _occurrence_id?: string
              _webinar_id: string
            }
            Returns: {
              join_token: string
              registration_id: string
            }[]
          }
      start_due_occurrences: {
        Args: never
        Returns: {
          occurrence_id: string
          webinar_id: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "host" | "attendee"
      webinar_kind: "live" | "automated" | "hybrid"
      webinar_status: "draft" | "scheduled" | "live" | "ended" | "canceled"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["admin", "host", "attendee"],
      webinar_kind: ["live", "automated", "hybrid"],
      webinar_status: ["draft", "scheduled", "live", "ended", "canceled"],
    },
  },
} as const
