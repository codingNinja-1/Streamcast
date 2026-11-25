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
      app_config: {
        Row: {
          banner_enabled: boolean
          banner_message: string
          banner_variant: string
          contact_email: string
          contact_instagram: string
          contact_tiktok: string
          contact_whatsapp: string
          contact_x: string
          id: boolean
          meta_pixel_id: string
          nurture_enabled: boolean
          nurture_started_at: string | null
          pro_price_naira: number
          referral_enabled: boolean
          referral_reward_period: string
          referral_threshold: number
          tiktok_pixel_id: string
          updated_at: string
        }
        Insert: {
          banner_enabled?: boolean
          banner_message?: string
          banner_variant?: string
          contact_email?: string
          contact_instagram?: string
          contact_tiktok?: string
          contact_whatsapp?: string
          contact_x?: string
          id?: boolean
          meta_pixel_id?: string
          nurture_enabled?: boolean
          nurture_started_at?: string | null
          pro_price_naira?: number
          referral_enabled?: boolean
          referral_reward_period?: string
          referral_threshold?: number
          tiktok_pixel_id?: string
          updated_at?: string
        }
        Update: {
          banner_enabled?: boolean
          banner_message?: string
          banner_variant?: string
          contact_email?: string
          contact_instagram?: string
          contact_tiktok?: string
          contact_whatsapp?: string
          contact_x?: string
          id?: boolean
          meta_pixel_id?: string
          nurture_enabled?: boolean
          nurture_started_at?: string | null
          pro_price_naira?: number
          referral_enabled?: boolean
          referral_reward_period?: string
          referral_threshold?: number
          tiktok_pixel_id?: string
          updated_at?: string
        }
        Relationships: []
      }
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
      bill_invoices: {
        Row: {
          client_name: string | null
          created_at: string
          currency: string | null
          data: Json
          id: string
          issue_date: string | null
          number: string | null
          total: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          client_name?: string | null
          created_at?: string
          currency?: string | null
          data: Json
          id: string
          issue_date?: string | null
          number?: string | null
          total?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          client_name?: string | null
          created_at?: string
          currency?: string | null
          data?: Json
          id?: string
          issue_date?: string | null
          number?: string | null
          total?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bill_invoices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "bill_users"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_outbox: {
        Row: {
          created_at: string
          error: string | null
          id: number
          kind: string
          link: string | null
          sent_at: string | null
          to_email: string
          to_name: string | null
        }
        Insert: {
          created_at?: string
          error?: string | null
          id?: number
          kind: string
          link?: string | null
          sent_at?: string | null
          to_email: string
          to_name?: string | null
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: number
          kind?: string
          link?: string | null
          sent_at?: string | null
          to_email?: string
          to_name?: string | null
        }
        Relationships: []
      }
      bill_profiles: {
        Row: {
          data: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          data: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          data?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bill_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "bill_users"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_tokens: {
        Row: {
          created_at: string
          expires_at: string
          kind: string
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          kind: string
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          kind?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bill_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "bill_users"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_users: {
        Row: {
          confirmed_at: string | null
          created_at: string
          email: string
          id: string
          last_sign_in_at: string | null
          name: string | null
          password_hash: string
        }
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          email: string
          id?: string
          last_sign_in_at?: string | null
          name?: string | null
          password_hash: string
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          email?: string
          id?: string
          last_sign_in_at?: string | null
          name?: string | null
          password_hash?: string
        }
        Relationships: []
      }
      billing_transactions: {
        Row: {
          amount_kobo: number
          channel: string | null
          created_at: string
          currency: string
          customer_email: string | null
          id: string
          paid_at: string | null
          reference: string
          user_id: string | null
        }
        Insert: {
          amount_kobo: number
          channel?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          id?: string
          paid_at?: string | null
          reference: string
          user_id?: string | null
        }
        Update: {
          amount_kobo?: number
          channel?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          id?: string
          paid_at?: string | null
          reference?: string
          user_id?: string | null
        }
        Relationships: []
      }
      blog_posts: {
        Row: {
          author_id: string | null
          body: string
          cover_url: string | null
          created_at: string
          excerpt: string
          id: string
          published_at: string | null
          slug: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          body?: string
          cover_url?: string | null
          created_at?: string
          excerpt?: string
          id?: string
          published_at?: string | null
          slug: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          body?: string
          cover_url?: string | null
          created_at?: string
          excerpt?: string
          id?: string
          published_at?: string | null
          slug?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          body: string
          created_at: string
          display_name: string
          id: number
          is_ai: boolean
          reaction_delay_seconds: number | null
          reply_to_id: number | null
          user_id: string | null
          video_offset_seconds: number | null
          webinar_id: string
        }
        Insert: {
          body: string
          created_at?: string
          display_name: string
          id?: number
          is_ai?: boolean
          reaction_delay_seconds?: number | null
          reply_to_id?: number | null
          user_id?: string | null
          video_offset_seconds?: number | null
          webinar_id: string
        }
        Update: {
          body?: string
          created_at?: string
          display_name?: string
          id?: number
          is_ai?: boolean
          reaction_delay_seconds?: number | null
          reply_to_id?: number | null
          user_id?: string | null
          video_offset_seconds?: number | null
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "chat_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_locks: {
        Row: {
          locked_until: string
          name: string
        }
        Insert: {
          locked_until: string
          name: string
        }
        Update: {
          locked_until?: string
          name?: string
        }
        Relationships: []
      }
      email_jobs: {
        Row: {
          attempts: number
          created_at: string
          delivery_at: string | null
          delivery_detail: string | null
          delivery_status: string | null
          error: string | null
          id: string
          kind: string
          occurrence_id: string | null
          preview_html: string | null
          preview_subject: string | null
          provider_message_id: string | null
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
          delivery_at?: string | null
          delivery_detail?: string | null
          delivery_status?: string | null
          error?: string | null
          id?: string
          kind: string
          occurrence_id?: string | null
          preview_html?: string | null
          preview_subject?: string | null
          provider_message_id?: string | null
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
          delivery_at?: string | null
          delivery_detail?: string | null
          delivery_status?: string | null
          error?: string | null
          id?: string
          kind?: string
          occurrence_id?: string | null
          preview_html?: string | null
          preview_subject?: string | null
          provider_message_id?: string | null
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
      email_opt_outs: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          auto_enqueue: boolean
          body: string
          enabled: boolean
          host_id: string | null
          id: string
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
          host_id?: string | null
          id?: string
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
          host_id?: string | null
          id?: string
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
      host_contacts: {
        Row: {
          consent_at: string
          updated_at: string
          user_id: string
          whatsapp: string
        }
        Insert: {
          consent_at?: string
          updated_at?: string
          user_id: string
          whatsapp: string
        }
        Update: {
          consent_at?: string
          updated_at?: string
          user_id?: string
          whatsapp?: string
        }
        Relationships: []
      }
      mail_log: {
        Row: {
          category: string
          created_at: string
          delivery_at: string | null
          delivery_detail: string | null
          delivery_status: string | null
          error: string | null
          id: string
          mailbox: string | null
          ok: boolean
          provider_message_id: string | null
          resend: Json | null
          retried_at: string | null
          subject: string | null
          to_email: string
          user_id: string | null
        }
        Insert: {
          category: string
          created_at?: string
          delivery_at?: string | null
          delivery_detail?: string | null
          delivery_status?: string | null
          error?: string | null
          id?: string
          mailbox?: string | null
          ok: boolean
          provider_message_id?: string | null
          resend?: Json | null
          retried_at?: string | null
          subject?: string | null
          to_email: string
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          delivery_at?: string | null
          delivery_detail?: string | null
          delivery_status?: string | null
          error?: string | null
          id?: string
          mailbox?: string | null
          ok?: boolean
          provider_message_id?: string | null
          resend?: Json | null
          retried_at?: string | null
          subject?: string | null
          to_email?: string
          user_id?: string | null
        }
        Relationships: []
      }
      notification_reads: {
        Row: {
          notification_id: string
          read_at: string
          user_id: string
        }
        Insert: {
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          email_sent: boolean
          email_sent_at: string | null
          expires_at: string
          id: string
          metadata: Json | null
          read_at: string | null
          title: string
          type: string
          user_id: string | null
        }
        Insert: {
          body?: string | null
          created_at?: string
          email_sent?: boolean
          email_sent_at?: string | null
          expires_at?: string
          id?: string
          metadata?: Json | null
          read_at?: string | null
          title: string
          type: string
          user_id?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          email_sent?: boolean
          email_sent_at?: string | null
          expires_at?: string
          id?: string
          metadata?: Json | null
          read_at?: string | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      nurture_sends: {
        Row: {
          sent_at: string
          step: number
          user_id: string
        }
        Insert: {
          sent_at?: string
          step?: number
          user_id: string
        }
        Update: {
          sent_at?: string
          step?: number
          user_id?: string
        }
        Relationships: []
      }
      nurture_templates: {
        Row: {
          body: string
          cta_label: string
          cta_target: string
          day: number
          preheader: string
          step: number
          subject: string
          updated_at: string
        }
        Insert: {
          body: string
          cta_label: string
          cta_target?: string
          day: number
          preheader?: string
          step?: number
          subject: string
          updated_at?: string
        }
        Update: {
          body?: string
          cta_label?: string
          cta_target?: string
          day?: number
          preheader?: string
          step?: number
          subject?: string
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
          referral_code: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          referral_code?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          referral_code?: string | null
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
      rate_events: {
        Row: {
          created_at: string
          key: string
        }
        Insert: {
          created_at?: string
          key: string
        }
        Update: {
          created_at?: string
          key?: string
        }
        Relationships: []
      }
      recordings: {
        Row: {
          created_at: string
          duration_seconds: number | null
          egress_id: string
          egress_status: string | null
          file_path: string | null
          id: string
          label: string | null
          mux_asset_id: string | null
          mux_playback_id: string | null
          processing_error: string | null
          started_at: string
          stopped_at: string | null
          webinar_id: string
        }
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          egress_id: string
          egress_status?: string | null
          file_path?: string | null
          id?: string
          label?: string | null
          mux_asset_id?: string | null
          mux_playback_id?: string | null
          processing_error?: string | null
          started_at?: string
          stopped_at?: string | null
          webinar_id: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          egress_id?: string
          egress_status?: string | null
          file_path?: string | null
          id?: string
          label?: string | null
          mux_asset_id?: string | null
          mux_playback_id?: string | null
          processing_error?: string | null
          started_at?: string
          stopped_at?: string | null
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recordings_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          created_at: string
          id: string
          qualified_at: string | null
          referred_user_id: string
          referrer_id: string
          reward_batch: string | null
          rewarded_at: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referred_user_id: string
          referrer_id: string
          reward_batch?: string | null
          rewarded_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referred_user_id?: string
          referrer_id?: string
          reward_batch?: string | null
          rewarded_at?: string | null
        }
        Relationships: []
      }
      registrations: {
        Row: {
          email: string
          id: string
          join_token: string
          name: string | null
          occurrence_id: string | null
          phone: string | null
          registered_at: string
          source: string | null
          user_id: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          webinar_id: string
        }
        Insert: {
          email: string
          id?: string
          join_token?: string
          name?: string | null
          occurrence_id?: string | null
          phone?: string | null
          registered_at?: string
          source?: string | null
          user_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          webinar_id: string
        }
        Update: {
          email?: string
          id?: string
          join_token?: string
          name?: string | null
          occurrence_id?: string | null
          phone?: string | null
          registered_at?: string
          source?: string | null
          user_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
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
      smtp_settings: {
        Row: {
          account: string
          from_address: string | null
          host: string
          password: string
          port: number
          updated_at: string
          updated_by: string | null
          username: string
        }
        Insert: {
          account: string
          from_address?: string | null
          host: string
          password: string
          port: number
          updated_at?: string
          updated_by?: string | null
          username: string
        }
        Update: {
          account?: string
          from_address?: string | null
          host?: string
          password?: string
          port?: number
          updated_at?: string
          updated_by?: string | null
          username?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          id: string
          last_failure_at: string | null
          last_failure_reason: string | null
          last_transaction_reference: string | null
          payment_method: string
          paystack_customer_code: string | null
          paystack_email_token: string | null
          paystack_plan_code: string | null
          paystack_subscription_code: string | null
          plan: string
          renewal_reminder_sent_at: string | null
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          id?: string
          last_failure_at?: string | null
          last_failure_reason?: string | null
          last_transaction_reference?: string | null
          payment_method?: string
          paystack_customer_code?: string | null
          paystack_email_token?: string | null
          paystack_plan_code?: string | null
          paystack_subscription_code?: string | null
          plan?: string
          renewal_reminder_sent_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          id?: string
          last_failure_at?: string | null
          last_failure_reason?: string | null
          last_transaction_reference?: string | null
          payment_method?: string
          paystack_customer_code?: string | null
          paystack_email_token?: string | null
          paystack_plan_code?: string | null
          paystack_subscription_code?: string | null
          plan?: string
          renewal_reminder_sent_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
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
      viewer_boosts: {
        Row: {
          created_at: string
          ended_notified_at: string | null
          expires_at: string
          host_id: string
          id: string
          quantity: number
          reminder_sent_at: string | null
          source: string
          starts_at: string
          webinar_id: string
        }
        Insert: {
          created_at?: string
          ended_notified_at?: string | null
          expires_at: string
          host_id: string
          id?: string
          quantity: number
          reminder_sent_at?: string | null
          source?: string
          starts_at?: string
          webinar_id: string
        }
        Update: {
          created_at?: string
          ended_notified_at?: string | null
          expires_at?: string
          host_id?: string
          id?: string
          quantity?: number
          reminder_sent_at?: string | null
          source?: string
          starts_at?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "viewer_boosts_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      webinar_handouts: {
        Row: {
          created_at: string
          file_path: string
          id: string
          label: string
          show_at_minutes: number
          webinar_id: string
        }
        Insert: {
          created_at?: string
          file_path: string
          id?: string
          label: string
          show_at_minutes?: number
          webinar_id: string
        }
        Update: {
          created_at?: string
          file_path?: string
          id?: string
          label?: string
          show_at_minutes?: number
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webinar_handouts_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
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
      webinar_reactions: {
        Row: {
          count: number
          emoji: string
          session_key: string
          webinar_id: string
        }
        Insert: {
          count?: number
          emoji: string
          session_key: string
          webinar_id: string
        }
        Update: {
          count?: number
          emoji?: string
          session_key?: string
          webinar_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webinar_reactions_webinar_id_fkey"
            columns: ["webinar_id"]
            isOneToOne: false
            referencedRelation: "webinars"
            referencedColumns: ["id"]
          },
        ]
      }
      webinars: {
        Row: {
          automation_pause_warned_at: string | null
          automation_paused_at: string | null
          chat_country: string | null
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
          meta_pixel_id: string | null
          mux_asset_id: string | null
          mux_pending_upload_id: string | null
          mux_playback_id: string | null
          pay_button_auto_minutes: number | null
          pay_button_enabled: boolean
          pay_button_label: string | null
          pay_button_url: string | null
          pay_offer_note: string | null
          pay_offer_title: string | null
          recording_url: string | null
          recurrence: Json | null
          scheduled_at: string
          simulated_viewers: number
          slug: string
          status: Database["public"]["Enums"]["webinar_status"]
          tiktok_pixel_id: string | null
          timezone: string
          title: string
          transcript_cues: Json | null
          transcript_status: string | null
          updated_at: string
          youtube_url: string | null
        }
        Insert: {
          automation_pause_warned_at?: string | null
          automation_paused_at?: string | null
          chat_country?: string | null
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
          meta_pixel_id?: string | null
          mux_asset_id?: string | null
          mux_pending_upload_id?: string | null
          mux_playback_id?: string | null
          pay_button_auto_minutes?: number | null
          pay_button_enabled?: boolean
          pay_button_label?: string | null
          pay_button_url?: string | null
          pay_offer_note?: string | null
          pay_offer_title?: string | null
          recording_url?: string | null
          recurrence?: Json | null
          scheduled_at: string
          simulated_viewers?: number
          slug: string
          status?: Database["public"]["Enums"]["webinar_status"]
          tiktok_pixel_id?: string | null
          timezone?: string
          title: string
          transcript_cues?: Json | null
          transcript_status?: string | null
          updated_at?: string
          youtube_url?: string | null
        }
        Update: {
          automation_pause_warned_at?: string | null
          automation_paused_at?: string | null
          chat_country?: string | null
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
          meta_pixel_id?: string | null
          mux_asset_id?: string | null
          mux_pending_upload_id?: string | null
          mux_playback_id?: string | null
          pay_button_auto_minutes?: number | null
          pay_button_enabled?: boolean
          pay_button_label?: string | null
          pay_button_url?: string | null
          pay_offer_note?: string | null
          pay_offer_title?: string | null
          recording_url?: string | null
          recurrence?: Json | null
          scheduled_at?: string
          simulated_viewers?: number
          slug?: string
          status?: Database["public"]["Enums"]["webinar_status"]
          tiktok_pixel_id?: string | null
          timezone?: string
          title?: string
          transcript_cues?: Json | null
          transcript_status?: string | null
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
      _bill_hash: {
        Args: { _token: string }
        Returns: string
      }
      _bill_new_token: {
        Args: { _kind: string; _ttl: number; _user: string }
        Returns: string
      }
      _bill_send_confirm: {
        Args: { _user: string }
        Returns: undefined
      }
      _bill_session: {
        Args: { _user: string }
        Returns: {
          session_token: string
          email: string
          name: string
        }[]
      }
      _bill_user: {
        Args: { _session: string }
        Returns: string
      }
      _client_ip: {
        Args: never
        Returns: string
      }
      add_reaction: {
        Args: { _emoji: string; _session_key: string; _webinar_id: string }
        Returns: number
      }
      add_simulated_viewers: {
        Args: { _qty: number; _webinar_id: string }
        Returns: undefined
      }
      apply_webinar_schedule_change: {
        Args: { _webinar_id: string }
        Returns: undefined
      }
      automation_allowed: {
        Args: { _host_id: string }
        Returns: boolean
      }
      bill_confirm: {
        Args: { _token: string }
        Returns: {
          session_token: string
          email: string
          name: string
        }[]
      }
      bill_delete_invoice: {
        Args: { _id: string; _session: string }
        Returns: undefined
      }
      bill_get_invoice: {
        Args: { _id: string; _session: string }
        Returns: Json
      }
      bill_get_profile: {
        Args: { _session: string }
        Returns: Json
      }
      bill_list_invoices: {
        Args: { _session: string }
        Returns: {
          id: string
          number: string
          client_name: string
          total: number
          currency: string
          issue_date: string
          updated_at: string
        }[]
      }
      bill_me: {
        Args: { _session: string }
        Returns: {
          email: string
          name: string
        }[]
      }
      bill_request_reset: {
        Args: { _email: string }
        Returns: string
      }
      bill_reset_password: {
        Args: { _password: string; _token: string }
        Returns: {
          session_token: string
          email: string
          name: string
        }[]
      }
      bill_save_invoice: {
        Args: { _data: Json; _id: string; _session: string; _total: number }
        Returns: undefined
      }
      bill_save_profile: {
        Args: { _data: Json; _session: string }
        Returns: undefined
      }
      bill_sign_in: {
        Args: { _email: string; _password: string }
        Returns: {
          status: string
          session_token: string
          email: string
          name: string
        }[]
      }
      bill_sign_out: {
        Args: { _session: string }
        Returns: undefined
      }
      bill_sign_up: {
        Args: { _email: string; _name?: string; _password: string }
        Returns: string
      }
      can_see_notification: {
        Args: { _type: string; _user_id: string }
        Returns: boolean
      }
      check_rate_limit: {
        Args: { _key: string; _max: number; _window: number }
        Returns: undefined
      }
      end_finished_occurrences: {
        Args: never
        Returns: number
      }
      end_occurrence: {
        Args: { _occurrence_id: string }
        Returns: undefined
      }
      enqueue_registration_emails: {
        Args: { _registration_id: string }
        Returns: undefined
      }
      generate_webinar_occurrences: {
        Args: { _webinar_id: string }
        Returns: number
      }
      get_current_live_occurrence: {
        Args: { _webinar_id: string }
        Returns: {
          id: string
          starts_at: string
          ends_at: string
          status: string
          live_started_at: string
        }[]
      }
      get_current_user_plan: {
        Args: never
        Returns: string
      }
      get_expired_free_recordings: {
        Args: never
        Returns: {
          id: string
          mux_asset_id: string
          file_path: string
        }[]
      }
      get_my_notifications: {
        Args: never
        Returns: {
          id: string
          type: string
          title: string
          body: string
          created_at: string
          read: boolean
        }[]
      }
      get_occurrence_by_join_token: {
        Args: { _join_token: string }
        Returns: {
          id: string
          starts_at: string
          ends_at: string
          status: string
          live_started_at: string
        }[]
      }
      get_referral_summary: {
        Args: never
        Returns: {
          code: string
          total: number
          qualified: number
          rewarded: number
          pending: number
        }[]
      }
      get_user_id_by_email: {
        Args: { _email: string }
        Returns: string
      }
      get_user_plan: {
        Args: { _user_id: string }
        Returns: string
      }
      get_webinar_pixels: {
        Args: { _slug: string }
        Returns: {
          meta_pixel_id: string
          tiktok_pixel_id: string
        }[]
      }
      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"]; _user_id: string }
        Returns: boolean
      }
      mark_email_job: {
        Args: { _error?: string; _id: string; _ok: boolean }
        Returns: undefined
      }
      mark_notifications_read: {
        Args: { _ids?: string[] }
        Returns: undefined
      }
      one_off_has_ended: {
        Args: { w: string }
        Returns: boolean
      }
      pop_due_email_jobs: {
        Args: { _limit?: number }
        Returns: {
          id: string
          kind: string
          to_email: string
          to_name: string
          webinar_id: string
          occurrence_id: string
          registration_id: string
        }[]
      }
      post_chat_message: {
        Args: { _body: string; _display_name: string; _join_token?: string; _reply_to_id?: number; _video_offset_seconds?: number; _webinar_id: string }
        Returns: number
      }
      process_referral_rewards: {
        Args: { _referrer: string }
        Returns: number
      }
      qualify_referral: {
        Args: { _referred: string }
        Returns: undefined
      }
      record_referral: {
        Args: { _code: string }
        Returns: undefined
      }
      refresh_simulated_viewers: {
        Args: { _webinar_id?: string }
        Returns: number
      }
      register_for_webinar: {
        Args: { _email: string; _name?: string; _occurrence_id?: string; _phone?: string; _webinar_id: string }
        Returns: {
          registration_id: string
          join_token: string
        }[]
      }
      release_cron_lock: {
        Args: { _name: string }
        Returns: undefined
      }
      reschedule_registration_emails: {
        Args: { _registration_id: string }
        Returns: undefined
      }
      reschedule_webinar_emails: {
        Args: { _webinar_id: string }
        Returns: undefined
      }
      seed_email_templates_for_host: {
        Args: { _host: string }
        Returns: undefined
      }
      set_my_whatsapp: {
        Args: { _whatsapp: string }
        Returns: undefined
      }
      set_registration_source: {
        Args: { _campaign?: string; _content?: string; _join_token: string; _medium?: string; _source?: string }
        Returns: undefined
      }
      set_support_role: {
        Args: { _on: boolean; _user_id: string }
        Returns: undefined
      }
      start_due_occurrences: {
        Args: never
        Returns: string[]
      }
      start_occurrence: {
        Args: { _occurrence_id: string }
        Returns: undefined
      }
      sync_automation_pauses: {
        Args: never
        Returns: {
          action: string
          webinar_id: string
          host_id: string
          title: string
          pause_at: string
        }[]
      }
      try_acquire_cron_lock: {
        Args: { _name: string; _ttl_seconds: number }
        Returns: boolean
      }
      update_app_config: {
        Args: { _banner_enabled?: boolean; _banner_message?: string; _banner_variant?: string; _pro_price_naira?: number; _referral_enabled?: boolean; _referral_reward_period?: string; _referral_threshold?: number }
        Returns: Database["public"]["Tables"]["app_config"]["Row"]
      }
      update_contact_links: {
        Args: { _email?: string; _instagram?: string; _tiktok?: string; _whatsapp?: string; _x?: string }
        Returns: Database["public"]["Tables"]["app_config"]["Row"]
      }
      update_marketing_pixels: {
        Args: { _meta_pixel_id?: string; _tiktok_pixel_id?: string }
        Returns: Database["public"]["Tables"]["app_config"]["Row"]
      }
      update_nurture_enabled: {
        Args: { _enabled: boolean }
        Returns: Database["public"]["Tables"]["app_config"]["Row"]
      }
      validate_registration_token: {
        Args: { _token: string; _webinar_id: string }
        Returns: boolean
      }
      webinar_has_registrant: {
        Args: { _webinar_id: string }
        Returns: Json
      }
      webinar_schedule_starts: {
        Args: { _webinar_id: string }
        Returns: string[]
      }
    }
    Enums: {
      app_role: "admin" | "host" | "attendee" | "support"
      subscription_status: "active" | "non_renewing" | "attention" | "cancelled" | "expired"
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
