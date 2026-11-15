export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          full_name: string
          role: 'admin' | 'loan_officer' | 'super_admin'
          status: 'active' | 'inactive'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          full_name: string
          role: 'admin' | 'loan_officer' | 'super_admin'
          status?: 'active' | 'inactive'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          full_name?: string
          role?: 'admin' | 'loan_officer' | 'super_admin'
          status?: 'active' | 'inactive'
          created_at?: string
          updated_at?: string
        }
      }
      settings: {
        Row: {
          key: string
          value: string
          description: string | null
          updated_by: string | null
          updated_at: string
        }
        Insert: {
          key: string
          value: string
          description?: string | null
          updated_by?: string | null
          updated_at?: string
        }
        Update: {
          key?: string
          value?: string
          description?: string | null
          updated_by?: string | null
          updated_at?: string
        }
      }
      audit_logs: {
        Row: {
          id: string
          actor_id: string | null
          action: string
          entity: string
          entity_id: string | null
          before_data: Json | null
          after_data: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          actor_id?: string | null
          action: string
          entity: string
          entity_id?: string | null
          before_data?: Json | null
          after_data?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          actor_id?: string | null
          action?: string
          entity?: string
          entity_id?: string | null
          before_data?: Json | null
          after_data?: Json | null
          created_at?: string
        }
      }
      borrowers: {
        Row: {
          id: string
          full_name: string
          birth_date: string
          phone: string
          address: string
          employer: string | null
          monthly_income: number | null
          id_type: string | null
          id_number: string | null
          notes: string | null
          created_by: string | null
          created_at: string
          updated_at: string
          archived_at: string | null
          archived_by: string | null
        }
        Insert: {
          id?: string
          full_name: string
          birth_date: string
          phone: string
          address: string
          employer?: string | null
          monthly_income?: number | null
          id_type?: string | null
          id_number?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
          archived_at?: string | null
          archived_by?: string | null
        }
        Update: {
          id?: string
          full_name?: string
          birth_date?: string
          phone?: string
          address?: string
          employer?: string | null
          monthly_income?: number | null
          id_type?: string | null
          id_number?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
          archived_at?: string | null
          archived_by?: string | null
        }
      }
      documents: {
        Row: {
          id: string
          borrower_id: string | null
          application_id: string | null
          type: string
          storage_path: string
          verified_by: string | null
          verified_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          borrower_id?: string | null
          application_id?: string | null
          type: string
          storage_path: string
          verified_by?: string | null
          verified_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          borrower_id?: string | null
          application_id?: string | null
          type?: string
          storage_path?: string
          verified_by?: string | null
          verified_at?: string | null
          created_at?: string
        }
      }
      applications: {
        Row: {
          id: string
          borrower_id: string
          amount: number
          borrowed_date: string
          term_months: number
          purpose: string | null
          repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          status: 'draft' | 'in_review' | 'approved' | 'declined' | 'withdrawn'
          decided_by: string | null
          decision_reason: string | null
          decision_at: string | null
          created_by: string | null
          created_at: string
          updated_at: string
          custom_rate: number | null
          rate_override_reason: string | null
          submission_source: 'admin' | 'online'
          possible_duplicate: boolean
          archived_at: string | null
          archived_by: string | null
          archive_parent_borrower_id: string | null
          first_viewed_at: string | null
          first_viewed_by: string | null
        }
        Insert: {
          id?: string
          borrower_id: string
          amount: number
          borrowed_date?: string
          term_months: number
          purpose?: string | null
          repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          status?: 'draft' | 'in_review' | 'approved' | 'declined' | 'withdrawn'
          decided_by?: string | null
          decision_reason?: string | null
          decision_at?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
          custom_rate?: number | null
          rate_override_reason?: string | null
          submission_source?: 'admin' | 'online'
          possible_duplicate?: boolean
          archived_at?: string | null
          archived_by?: string | null
          archive_parent_borrower_id?: string | null
          first_viewed_at?: string | null
          first_viewed_by?: string | null
        }
        Update: {
          id?: string
          borrower_id?: string
          amount?: number
          borrowed_date?: string
          term_months?: number
          purpose?: string | null
          repayment_style?: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          status?: 'draft' | 'in_review' | 'approved' | 'declined' | 'withdrawn'
          decided_by?: string | null
          decision_reason?: string | null
          decision_at?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
          custom_rate?: number | null
          rate_override_reason?: string | null
          submission_source?: 'admin' | 'online'
          possible_duplicate?: boolean
          archived_at?: string | null
          archived_by?: string | null
          archive_parent_borrower_id?: string | null
          first_viewed_at?: string | null
          first_viewed_by?: string | null
        }
      }
      loans: {
        Row: {
          id: string
          application_id: string | null
          borrower_id: string
          principal: number
          monthly_rate: number
          term_months: number
          repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          disbursed_at: string | null
          maturity_date: string | null
          status: 'pending_disbursement' | 'active' | 'overdue' | 'paid' | 'written_off'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          application_id?: string | null
          borrower_id: string
          principal: number
          monthly_rate: number
          term_months: number
          repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          disbursed_at?: string | null
          maturity_date?: string | null
          status?: 'pending_disbursement' | 'active' | 'overdue' | 'paid' | 'written_off'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          application_id?: string | null
          borrower_id?: string
          principal?: number
          monthly_rate?: number
          term_months?: number
          repayment_style?: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          disbursed_at?: string | null
          maturity_date?: string | null
          status?: 'pending_disbursement' | 'active' | 'overdue' | 'paid' | 'written_off'
          created_at?: string
          updated_at?: string
        }
      }
      schedule_items: {
        Row: {
          id: string
          loan_id: string
          installment_no: number
          due_date: string
          principal_due: number
          interest_due: number
          principal_paid: number
          interest_paid: number
          status: 'pending' | 'paid' | 'partial' | 'overdue'
          created_at: string
          version_id: string | null
          planned_principal: number | null
          planned_interest: number | null
          planned_total: number | null
          planned_due_date: string | null
        }
        Insert: {
          id?: string
          loan_id: string
          installment_no: number
          due_date: string
          principal_due: number
          interest_due: number
          principal_paid?: number
          interest_paid?: number
          status?: 'pending' | 'paid' | 'partial' | 'overdue'
          created_at?: string
          version_id?: string | null
          planned_principal?: number | null
          planned_interest?: number | null
          planned_total?: number | null
          planned_due_date?: string | null
        }
        Update: {
          id?: string
          loan_id?: string
          installment_no?: number
          due_date?: string
          principal_due?: number
          interest_due?: number
          principal_paid?: number
          interest_paid?: number
          status?: 'pending' | 'paid' | 'partial' | 'overdue'
          created_at?: string
          version_id?: string | null
          planned_principal?: number | null
          planned_interest?: number | null
          planned_total?: number | null
          planned_due_date?: string | null
        }
      }
      schedule_versions: {
        Row: {
          id: string
          loan_id: string
          version_no: number
          trigger_type: 'original' | 'payment' | 'reversal' | 'backdated_payment' | 'extension' | 'restructure' | 'settings_change'
          trigger_ref: string | null
          mode: 'A_keep_term' | 'B_extend' | null
          reason: string | null
          principal_outstanding: number
          interest_outstanding: number
          penalty_outstanding: number
          is_current: boolean
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          loan_id: string
          version_no: number
          trigger_type: 'original' | 'payment' | 'reversal' | 'backdated_payment' | 'extension' | 'restructure' | 'settings_change'
          trigger_ref?: string | null
          mode?: 'A_keep_term' | 'B_extend' | null
          reason?: string | null
          principal_outstanding?: number
          interest_outstanding?: number
          penalty_outstanding?: number
          is_current?: boolean
          created_by?: string | null
          created_at?: string
        }
        Update: { is_current?: boolean }
      }
      ledger_entries: {
        Row: {
          id: string
          loan_id: string
          type: 'disbursement' | 'interest' | 'principal' | 'penalty' | 'fee' | 'adjustment' | 'interest_charge' | 'penalty_charge' | 'penalty_waiver' | 'payment_penalty' | 'payment_interest' | 'payment_principal' | 'reversal'
          amount: number
          balance_after: number
          payment_id: string | null
          created_by: string | null
          created_at: string
          reversal_of: string | null
        }
        Insert: {
          id?: string
          loan_id: string
          type: 'disbursement' | 'interest' | 'principal' | 'penalty' | 'fee' | 'adjustment' | 'interest_charge' | 'penalty_charge' | 'penalty_waiver' | 'payment_penalty' | 'payment_interest' | 'payment_principal' | 'reversal'
          amount: number
          balance_after: number
          payment_id?: string | null
          created_by?: string | null
          created_at?: string
          reversal_of?: string | null
        }
        Update: {
          id?: string
          loan_id?: string
          type?: 'disbursement' | 'interest' | 'principal' | 'penalty' | 'fee' | 'adjustment' | 'interest_charge' | 'penalty_charge' | 'penalty_waiver' | 'payment_penalty' | 'payment_interest' | 'payment_principal' | 'reversal'
          amount?: number
          balance_after?: number
          payment_id?: string | null
          created_by?: string | null
          created_at?: string
          reversal_of?: string | null
        }
      }
      payments: {
        Row: {
          id: string
          loan_id: string
          amount: number
          payment_type: 'principal' | 'interest' | 'penalty' | 'installment'
          principal_allocated: number
          interest_allocated: number
          method: 'cash' | 'bank' | 'e_wallet' | 'check'
          reference: string | null
          proof_file: string | null
          status: 'pending' | 'confirmed' | 'rejected' | 'reversed'
          received_at: string
          recorded_by: string | null
          created_at: string
          allocation_override_reason: string | null
          minimum_approved_by: string | null
          minimum_approval_reason: string | null
        }
        Insert: {
          id?: string
          loan_id: string
          amount: number
          payment_type?: 'principal' | 'interest' | 'penalty' | 'installment'
          principal_allocated?: number
          interest_allocated?: number
          method: 'cash' | 'bank' | 'e_wallet' | 'check'
          reference?: string | null
          proof_file?: string | null
          status?: 'pending' | 'confirmed' | 'rejected' | 'reversed'
          received_at: string
          recorded_by?: string | null
          created_at?: string
          allocation_override_reason?: string | null
          minimum_approved_by?: string | null
          minimum_approval_reason?: string | null
        }
        Update: {
          id?: string
          loan_id?: string
          amount?: number
          payment_type?: 'principal' | 'interest' | 'penalty' | 'installment'
          principal_allocated?: number
          interest_allocated?: number
          method?: 'cash' | 'bank' | 'e_wallet' | 'check'
          reference?: string | null
          proof_file?: string | null
          status?: 'pending' | 'confirmed' | 'rejected' | 'reversed'
          received_at?: string
          recorded_by?: string | null
          created_at?: string
          allocation_override_reason?: string | null
          minimum_approved_by?: string | null
          minimum_approval_reason?: string | null
        }
      }
      penalties_fees: {
        Row: {
          id: string
          loan_id: string
          kind: 'late_payment' | 'processing_fee' | 'early_payoff_fee' | 'other'
          amount: number
          reason: string | null
          waived_by: string | null
          waived_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          loan_id: string
          kind: 'late_payment' | 'processing_fee' | 'early_payoff_fee' | 'other'
          amount: number
          reason?: string | null
          waived_by?: string | null
          waived_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          loan_id?: string
          kind?: 'late_payment' | 'processing_fee' | 'early_payoff_fee' | 'other'
          amount?: number
          reason?: string | null
          waived_by?: string | null
          waived_at?: string | null
          created_at?: string
        }
      }
      collection_notes: {
        Row: {
          id: string
          loan_id: string
          note: string
          promise_date: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          loan_id: string
          note: string
          promise_date?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          loan_id?: string
          note?: string
          promise_date?: string | null
          created_by?: string | null
          created_at?: string
        }
      }
      loan_events: {
        Row: {
          id: string
          loan_id: string
          event_type: 'partial_payment' | 'missed_payment' | 'extension' | 'restructure' | 'penalty_waiver' | 'write_off'
          reason: string
          details: Json | null
          requested_by: string
          approved_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          loan_id: string
          event_type: 'partial_payment' | 'missed_payment' | 'extension' | 'restructure' | 'penalty_waiver' | 'write_off'
          reason: string
          details?: Json | null
          requested_by: string
          approved_by?: string | null
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['loan_events']['Insert']>
      }
      payment_schedule_allocations: {
        Row: {
          id: string
          payment_id: string
          schedule_item_id: string | null
          penalty_amount: number
          interest_amount: number
          principal_amount: number
          created_at: string
        }
        Insert: {
          id?: string
          payment_id: string
          schedule_item_id?: string | null
          penalty_amount?: number
          interest_amount?: number
          principal_amount?: number
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['payment_schedule_allocations']['Insert']>
      }
      loan_period_charges: {
        Row: {
          id: string
          loan_id: string
          period_date: string
          charge_type: 'interest_charge' | 'penalty_charge'
          amount: number
          schedule_item_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          loan_id: string
          period_date: string
          charge_type: 'interest_charge' | 'penalty_charge'
          amount: number
          schedule_item_id?: string | null
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['loan_period_charges']['Insert']>
      }
    }
    Functions: {
      new_application_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_application_viewed: {
        Args: { p_application_id: string }
        Returns: undefined
      }
      archive_borrower_records: {
        Args: { p_borrower_id: string }
        Returns: undefined
      }
      restore_borrower_records: {
        Args: { p_borrower_id: string }
        Returns: undefined
      }
      archive_application_record: {
        Args: { p_application_id: string }
        Returns: undefined
      }
      restore_application_record: {
        Args: { p_application_id: string }
        Returns: undefined
      }
      permanently_delete_archived_borrower: {
        Args: { p_borrower_id: string }
        Returns: undefined
      }
      permanently_delete_archived_application: {
        Args: { p_application_id: string }
        Returns: undefined
      }
      submit_public_application: {
        Args: {
          p_full_name: string
          p_birth_date: string
          p_phone: string
          p_address: string
          p_employer: string | null
          p_monthly_income: number | null
          p_id_type: string | null
          p_id_number: string | null
          p_amount: number
          p_term_months: number
          p_purpose: string
          p_repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          p_submission_fingerprint: string
        }
        Returns: { application_reference: string }[]
      }
      approve_application_and_create_loan: {
        Args: { p_application_id: string; p_monthly_rate: number }
        Returns: string
      }
      update_pending_application_and_loan: {
        Args: {
          p_application_id: string
          p_borrower_id: string
          p_amount: number
          p_borrowed_date: string
          p_term_months: number
          p_purpose: string | null
          p_repayment_style: 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM'
          p_monthly_rate: number
          p_custom_rate: number | null
          p_rate_override_reason: string | null
        }
        Returns: string
      }
      record_payment: {
        Args: {
          p_payment_id: string
          p_loan_id: string
          p_amount: number
          p_received_at: string
        }
        Returns: undefined
      }
      regenerate_schedule: {
        Args: {
          p_loan_id: string
          p_as_of: string
          p_mode?: 'A_keep_term' | 'B_extend'
          p_reason?: string
          p_actor?: string
          p_trigger_ref?: string | null
          p_trigger_type?: 'payment' | 'reversal' | 'backdated_payment' | 'extension' | 'restructure' | 'settings_change'
        }
        Returns: string
      }
      record_loan_disbursement: {
        Args: { p_loan_id: string; p_disbursed_at: string }
        Returns: undefined
      }
      reverse_payment: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: undefined
      }
      approve_payment_minimum_exception: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: undefined
      }
      post_due_loan_charges: {
        Args: { p_as_of?: string }
        Returns: number
      }
    }
    Views: {
      loan_principal_balances: {
        Row: { loan_id: string; principal_outstanding: number }
        Relationships: []
      }
      v_active_loans: { Row: { count: number }; Relationships: [] }
      v_outstanding_principal: { Row: { total: number }; Relationships: [] }
      v_overdue_loans: { Row: { count: number; total_amount: number }; Relationships: [] }
      v_aging_buckets: {
        Row: { bucket: string | null; loan_count: number; total_amount: number }
        Relationships: []
      }
      v_portfolio_at_risk: { Row: { percentage: number }; Relationships: [] }
      v_pending_applications: { Row: { count: number }; Relationships: [] }
      v_disbursed_month: { Row: { total: number }; Relationships: [] }
      v_collected_month: { Row: { total: number }; Relationships: [] }
      v_interest_earned_month: { Row: { total: number }; Relationships: [] }
      v_expected_interest_30days: { Row: { total: number }; Relationships: [] }
      v_approval_rate: { Row: { percentage: number }; Relationships: [] }
      v_write_offs: { Row: { percentage: number }; Relationships: [] }
      v_repeat_borrowers: { Row: { percentage: number }; Relationships: [] }
      v_due_this_week: {
        Row: {
          id: string
          principal: number
          borrower_name: string
          phone: string
          installment_no: number
          due_date: string
          total_due: number
          amount_paid: number
        }
        Relationships: []
      }
      loan_current_due: {
        Row: {
          loan_id: string
          version_id: string
          schedule_item_id: string
          installment_no: number
          due_date: string
          planned_principal: number | null
          planned_interest: number | null
          planned_total: number | null
          principal_outstanding: number
          interest_arrears: number
          current_interest: number
          penalty_outstanding: number
          total_due_now: number
          amount_paid: number
          status: string
        }
        Relationships: []
      }
    }
  }
}
