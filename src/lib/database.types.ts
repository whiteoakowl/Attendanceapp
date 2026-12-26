
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "absence_forms": {
                  Row: {
                    "access_code": string,"allow_date_range": boolean,"apply_to_classes": boolean,"ask_contact_phone": boolean,"auto_approve": boolean,"background_color": string,"confirmation_message": string,"created_at": string,"description": string,"header_image_path": string | null,"organization_id": string,"primary_color": string,"published": boolean,"questions": NonNullable<Json>,"reason_options": (string)[],"require_reason": boolean,"show_logo": boolean,"slug": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_code": string,"allow_date_range"?: boolean,"apply_to_classes"?: boolean,"ask_contact_phone"?: boolean,"auto_approve"?: boolean,"background_color"?: string,"confirmation_message"?: string,"created_at"?: string,"description"?: string,"header_image_path"?: string | null,"organization_id": string,"primary_color"?: string,"published"?: boolean,"questions"?: NonNullable<Json>,"reason_options"?: (string)[],"require_reason"?: boolean,"show_logo"?: boolean,"slug": string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "access_code"?: string,"allow_date_range"?: boolean,"apply_to_classes"?: boolean,"ask_contact_phone"?: boolean,"auto_approve"?: boolean,"background_color"?: string,"confirmation_message"?: string,"created_at"?: string,"description"?: string,"header_image_path"?: string | null,"organization_id"?: string,"primary_color"?: string,"published"?: boolean,"questions"?: NonNullable<Json>,"reason_options"?: (string)[],"require_reason"?: boolean,"show_logo"?: boolean,"slug"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "absence_forms_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"absence_submissions": {
                  Row: {
                    "answers": NonNullable<Json>,"created_at": string,"details": string | null,"end_date": string,"id": string,"idempotency_key": string | null,"organization_id": string,"reason": string | null,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"source": string,"start_date": string,"status": Database["public"]['Enums']["absence_status"],"student_id": string,"submitted_ip": string | null,"submitter_email": string | null,"submitter_name": string,"submitter_phone": string | null,"submitter_relationship": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"details"?: string | null,"end_date": string,"id"?: string,"idempotency_key"?: string | null,"organization_id": string,"reason"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source"?: string,"start_date": string,"status"?: Database["public"]['Enums']["absence_status"],"student_id": string,"submitted_ip"?: string | null,"submitter_email"?: string | null,"submitter_name": string,"submitter_phone"?: string | null,"submitter_relationship"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"details"?: string | null,"end_date"?: string,"id"?: string,"idempotency_key"?: string | null,"organization_id"?: string,"reason"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source"?: string,"start_date"?: string,"status"?: Database["public"]['Enums']["absence_status"],"student_id"?: string,"submitted_ip"?: string | null,"submitter_email"?: string | null,"submitter_name"?: string,"submitter_phone"?: string | null,"submitter_relationship"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "absence_submissions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "absence_submissions_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["id"]
    }
                  ]
                },"attendance_record_changes": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"id": number,"new_check_in_at": string | null,"new_check_out_at": string | null,"new_note": string | null,"new_status": Database["public"]['Enums']["attendance_status"],"old_check_in_at": string | null,"old_check_out_at": string | null,"old_note": string | null,"old_status": Database["public"]['Enums']["attendance_status"] | null,"organization_id": string,"reason": string | null,"record_id": string,"session_id": string,"source": string | null,"student_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_check_in_at"?: string | null,"new_check_out_at"?: string | null,"new_note"?: string | null,"new_status": Database["public"]['Enums']["attendance_status"],"old_check_in_at"?: string | null,"old_check_out_at"?: string | null,"old_note"?: string | null,"old_status"?: Database["public"]['Enums']["attendance_status"] | null,"organization_id": string,"reason"?: string | null,"record_id": string,"session_id": string,"source"?: string | null,"student_id": string
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_check_in_at"?: string | null,"new_check_out_at"?: string | null,"new_note"?: string | null,"new_status"?: Database["public"]['Enums']["attendance_status"],"old_check_in_at"?: string | null,"old_check_out_at"?: string | null,"old_note"?: string | null,"old_status"?: Database["public"]['Enums']["attendance_status"] | null,"organization_id"?: string,"reason"?: string | null,"record_id"?: string,"session_id"?: string,"source"?: string | null,"student_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_record_changes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_record_changes_record_id_fkey"
      columns: ["record_id"]
isOneToOne: false
      referencedRelation: "attendance_records"
      referencedColumns: ["id"]
    }
                  ]
                },"attendance_records": {
                  Row: {
                    "absence_id": string | null,"check_in_at": string | null,"check_in_source": string | null,"check_out_at": string | null,"check_out_source": string | null,"checked_in_by": string | null,"checked_out_by": string | null,"created_at": string,"id": string,"kiosk_id": string | null,"note": string | null,"organization_id": string,"session_id": string,"status": Database["public"]['Enums']["attendance_status"],"student_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "absence_id"?: string | null,"check_in_at"?: string | null,"check_in_source"?: string | null,"check_out_at"?: string | null,"check_out_source"?: string | null,"checked_in_by"?: string | null,"checked_out_by"?: string | null,"created_at"?: string,"id"?: string,"kiosk_id"?: string | null,"note"?: string | null,"organization_id": string,"session_id": string,"status"?: Database["public"]['Enums']["attendance_status"],"student_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "absence_id"?: string | null,"check_in_at"?: string | null,"check_in_source"?: string | null,"check_out_at"?: string | null,"check_out_source"?: string | null,"checked_in_by"?: string | null,"checked_out_by"?: string | null,"created_at"?: string,"id"?: string,"kiosk_id"?: string | null,"note"?: string | null,"organization_id"?: string,"session_id"?: string,"status"?: Database["public"]['Enums']["attendance_status"],"student_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_records_absence_id_fkey"
      columns: ["absence_id"]
isOneToOne: false
      referencedRelation: "absence_submissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_records_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_records_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "attendance_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_records_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["id"]
    }
                  ]
                },"attendance_sessions": {
                  Row: {
                    "class_id": string | null,"created_at": string,"created_by": string | null,"id": string,"late_after_minutes": number,"notes": string | null,"organization_id": string,"session_date": string,"start_time": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"late_after_minutes": number,"notes"?: string | null,"organization_id": string,"session_date": string,"start_time": string
                  }
                  Update: {
                    "class_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"late_after_minutes"?: number,"notes"?: string | null,"organization_id"?: string,"session_date"?: string,"start_time"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_sessions_class_id_fkey"
      columns: ["class_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_sessions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity": string,"entity_id": string | null,"id": number,"organization_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity": string,"entity_id"?: string | null,"id"?: never,"organization_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity"?: string,"entity_id"?: string | null,"id"?: never,"organization_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_events": {
                  Row: {
                    "error": string | null,"event_id": string,"organization_id": string | null,"payload": NonNullable<Json>,"processed_at": string | null,"received_at": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "error"?: string | null,"event_id": string,"organization_id"?: string | null,"payload": NonNullable<Json>,"processed_at"?: string | null,"received_at"?: string,"type": string
                  }
                  Update: {
                    "error"?: string | null,"event_id"?: string,"organization_id"?: string | null,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"received_at"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_payments": {
                  Row: {
                    "amount_cents": number | null,"created_at": string,"currency": string | null,"due_date": string | null,"id": string,"invoice_number": string | null,"organization_id": string,"paid_at": string | null,"public_url": string | null,"square_invoice_id": string,"square_subscription_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents"?: number | null,"created_at"?: string,"currency"?: string | null,"due_date"?: string | null,"id"?: string,"invoice_number"?: string | null,"organization_id": string,"paid_at"?: string | null,"public_url"?: string | null,"square_invoice_id": string,"square_subscription_id"?: string | null,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number | null,"created_at"?: string,"currency"?: string | null,"due_date"?: string | null,"id"?: string,"invoice_number"?: string | null,"organization_id"?: string,"paid_at"?: string | null,"public_url"?: string | null,"square_invoice_id"?: string,"square_subscription_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_payments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"blocked_email_domains": {
                  Row: {
                    "created_at": string,"created_by": string | null,"domain": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"domain": string,"reason"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"domain"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"check_in_events": {
                  Row: {
                    "actor_user_id": string | null,"client_event_id": string,"created_at": string,"direction": string,"id": number,"kiosk_id": string | null,"occurred_at": string,"organization_id": string,"record_id": string | null,"result": NonNullable<Json>,"scanned_code": string,"session_id": string | null,"source": string,"student_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_user_id"?: string | null,"client_event_id": string,"created_at"?: string,"direction": string,"id"?: never,"kiosk_id"?: string | null,"occurred_at": string,"organization_id": string,"record_id"?: string | null,"result": NonNullable<Json>,"scanned_code": string,"session_id"?: string | null,"source": string,"student_id"?: string | null
                  }
                  Update: {
                    "actor_user_id"?: string | null,"client_event_id"?: string,"created_at"?: string,"direction"?: string,"id"?: never,"kiosk_id"?: string | null,"occurred_at"?: string,"organization_id"?: string,"record_id"?: string | null,"result"?: NonNullable<Json>,"scanned_code"?: string,"session_id"?: string | null,"source"?: string,"student_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_in_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_in_events_record_id_fkey"
      columns: ["record_id"]
isOneToOne: false
      referencedRelation: "attendance_records"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_in_events_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "attendance_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_in_events_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["id"]
    }
                  ]
                },"class_enrollments": {
                  Row: {
                    "class_id": string,"created_at": string,"id": string,"organization_id": string,"student_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id": string,"created_at"?: string,"id"?: string,"organization_id": string,"student_id": string
                  }
                  Update: {
                    "class_id"?: string,"created_at"?: string,"id"?: string,"organization_id"?: string,"student_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_enrollments_class_id_fkey"
      columns: ["class_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_enrollments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_enrollments_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["id"]
    }
                  ]
                },"classes": {
                  Row: {
                    "archived_at": string | null,"color": string,"created_at": string,"description": string | null,"end_time": string | null,"id": string,"late_after_minutes": number | null,"location": string | null,"meeting_days": (number)[],"name": string,"organization_id": string,"start_time": string | null,"teacher": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"color"?: string,"created_at"?: string,"description"?: string | null,"end_time"?: string | null,"id"?: string,"late_after_minutes"?: number | null,"location"?: string | null,"meeting_days"?: (number)[],"name": string,"organization_id": string,"start_time"?: string | null,"teacher"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"color"?: string,"created_at"?: string,"description"?: string | null,"end_time"?: string | null,"id"?: string,"late_after_minutes"?: number | null,"location"?: string | null,"meeting_days"?: (number)[],"name"?: string,"organization_id"?: string,"start_time"?: string | null,"teacher"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "classes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"error_events": {
                  Row: {
                    "created_at": string,"detail": string | null,"fingerprint": string,"id": number,"message": string,"release": string | null,"source": string,"url": string | null,"user_agent": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detail"?: string | null,"fingerprint": string,"id"?: never,"message": string,"release"?: string | null,"source": string,"url"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"detail"?: string | null,"fingerprint"?: string,"id"?: never,"message"?: string,"release"?: string | null,"source"?: string,"url"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"import_batches": {
                  Row: {
                    "created_at": string,"created_by": string | null,"file_name": string,"id": string,"organization_id": string,"summary": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"file_name": string,"id"?: string,"organization_id": string,"summary"?: NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"file_name"?: string,"id"?: string,"organization_id"?: string,"summary"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_batches_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"kiosk_devices": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"kiosk_id": string,"last_seen_at": string | null,"name": string,"organization_id": string,"revoked_at": string | null,"token_hash": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kiosk_id": string,"last_seen_at"?: string | null,"name": string,"organization_id": string,"revoked_at"?: string | null,"token_hash": string,"user_agent"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kiosk_id"?: string,"last_seen_at"?: string | null,"name"?: string,"organization_id"?: string,"revoked_at"?: string | null,"token_hash"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "kiosk_devices_kiosk_id_fkey"
      columns: ["kiosk_id"]
isOneToOne: false
      referencedRelation: "kiosks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kiosk_devices_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"kiosk_pairings": {
                  Row: {
                    "code_hash": string,"created_by": string | null,"device_name": string,"expires_at": string,"kiosk_id": string,"organization_id": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_by"?: string | null,"device_name": string,"expires_at": string,"kiosk_id": string,"organization_id": string,"used_at"?: string | null
                  }
                  Update: {
                    "code_hash"?: string,"created_by"?: string | null,"device_name"?: string,"expires_at"?: string,"kiosk_id"?: string,"organization_id"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "kiosk_pairings_kiosk_id_fkey"
      columns: ["kiosk_id"]
isOneToOne: false
      referencedRelation: "kiosks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kiosk_pairings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"kiosks": {
                  Row: {
                    "class_id": string | null,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"exit_pin_hash": string | null,"has_exit_pin": boolean | null,"id": string,"idle_seconds": number,"inputs": (string)[],"is_active": boolean,"layout": string,"mode": string,"name": string,"name_format": string,"organization_id": string,"result_seconds": number,"sound": boolean,"template": string,"theme": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"exit_pin_hash"?: string | null,"has_exit_pin"?: never,"id"?: string,"idle_seconds"?: number,"inputs"?: (string)[],"is_active"?: boolean,"layout"?: string,"mode"?: string,"name": string,"name_format"?: string,"organization_id": string,"result_seconds"?: number,"sound"?: boolean,"template"?: string,"theme"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "class_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"exit_pin_hash"?: string | null,"has_exit_pin"?: never,"id"?: string,"idle_seconds"?: number,"inputs"?: (string)[],"is_active"?: boolean,"layout"?: string,"mode"?: string,"name"?: string,"name_format"?: string,"organization_id"?: string,"result_seconds"?: number,"sound"?: boolean,"template"?: string,"theme"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "kiosks_class_id_fkey"
      columns: ["class_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kiosks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_requests": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_reason": string | null,"details": NonNullable<Json>,"id": string,"organization_id": string,"requested_by": string | null,"status": Database["public"]['Enums']["approval_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_reason"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"organization_id": string,"requested_by"?: string | null,"status"?: Database["public"]['Enums']["approval_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_reason"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"organization_id"?: string,"requested_by"?: string | null,"status"?: Database["public"]['Enums']["approval_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"name_tag_templates": {
                  Row: {
                    "archived_at": string | null,"back": Json | null,"back_mode": string,"category": string,"created_at": string,"created_by": string | null,"front": NonNullable<Json>,"height_in": number,"id": string,"is_default": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null,"width_in": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"back"?: Json | null,"back_mode"?: string,"category"?: string,"created_at"?: string,"created_by"?: string | null,"front"?: NonNullable<Json>,"height_in": number,"id"?: string,"is_default"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null,"width_in": number
                  }
                  Update: {
                    "archived_at"?: string | null,"back"?: Json | null,"back_mode"?: string,"category"?: string,"created_at"?: string,"created_by"?: string | null,"front"?: NonNullable<Json>,"height_in"?: number,"id"?: string,"is_default"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"width_in"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "name_tag_templates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_log": {
                  Row: {
                    "channel": string,"created_at": string,"error": string | null,"id": string,"organization_id": string | null,"provider_message_id": string | null,"recipient": string,"status": string,"template": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"created_at"?: string,"error"?: string | null,"id"?: string,"organization_id"?: string | null,"provider_message_id"?: string | null,"recipient": string,"status": string,"template": string
                  }
                  Update: {
                    "channel"?: string,"created_at"?: string,"error"?: string | null,"id"?: string,"organization_id"?: string | null,"provider_message_id"?: string | null,"recipient"?: string,"status"?: string,"template"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_log_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_admin_notes": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"organization_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_admin_notes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_invites": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"organization_id": string,"revoked_at": string | null,"role": Database["public"]['Enums']["org_role"],"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id": string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["org_role"],"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id"?: string,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["org_role"],"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_invites_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_members": {
                  Row: {
                    "created_at": string,"id": string,"invited_by": string | null,"organization_id": string,"role": Database["public"]['Enums']["org_role"],"status": Database["public"]['Enums']["member_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id": string,"role"?: Database["public"]['Enums']["org_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invited_by"?: string | null,"organization_id"?: string,"role"?: Database["public"]['Enums']["org_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"approval_status": Database["public"]['Enums']["approval_status"],"approved_at": string | null,"billing_exempt": boolean,"city": string | null,"contact_email": string,"contact_name": string,"contact_phone": string | null,"country": string,"created_at": string,"created_by": string | null,"day_start_time": string,"deleted_at": string | null,"id": string,"late_after_minutes": number,"logo_path": string | null,"name": string,"org_type": string,"postal_code": string | null,"region": string | null,"slug": string,"sms_opt_in": boolean,"suspended_at": string | null,"timezone": string,"trial_ends_at": string | null,"trial_started_at": string | null,"updated_at": string,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"approval_status"?: Database["public"]['Enums']["approval_status"],"approved_at"?: string | null,"billing_exempt"?: boolean,"city"?: string | null,"contact_email"?: string,"contact_name"?: string,"contact_phone"?: string | null,"country"?: string,"created_at"?: string,"created_by"?: string | null,"day_start_time"?: string,"deleted_at"?: string | null,"id"?: string,"late_after_minutes"?: number,"logo_path"?: string | null,"name": string,"org_type"?: string,"postal_code"?: string | null,"region"?: string | null,"slug": string,"sms_opt_in"?: boolean,"suspended_at"?: string | null,"timezone"?: string,"trial_ends_at"?: string | null,"trial_started_at"?: string | null,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"approval_status"?: Database["public"]['Enums']["approval_status"],"approved_at"?: string | null,"billing_exempt"?: boolean,"city"?: string | null,"contact_email"?: string,"contact_name"?: string,"contact_phone"?: string | null,"country"?: string,"created_at"?: string,"created_by"?: string | null,"day_start_time"?: string,"deleted_at"?: string | null,"id"?: string,"late_after_minutes"?: number,"logo_path"?: string | null,"name"?: string,"org_type"?: string,"postal_code"?: string | null,"region"?: string | null,"slug"?: string,"sms_opt_in"?: boolean,"suspended_at"?: string | null,"timezone"?: string,"trial_ends_at"?: string | null,"trial_started_at"?: string | null,"updated_at"?: string,"website"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "default_trial_days": number,"grace_days": number,"id": boolean,"require_admin_mfa": boolean,"require_payment": boolean,"signup_domain_daily_limit": number,"signup_ip_daily_limit": number,"signups_enabled": boolean,"support_email": string | null,"support_phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "default_trial_days"?: number,"grace_days"?: number,"id"?: boolean,"require_admin_mfa"?: boolean,"require_payment"?: boolean,"signup_domain_daily_limit"?: number,"signup_ip_daily_limit"?: number,"signups_enabled"?: boolean,"support_email"?: string | null,"support_phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "default_trial_days"?: number,"grace_days"?: number,"id"?: boolean,"require_admin_mfa"?: boolean,"require_payment"?: boolean,"signup_domain_daily_limit"?: number,"signup_ip_daily_limit"?: number,"signups_enabled"?: boolean,"support_email"?: string | null,"support_phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hits"?: number,"key": string,"window_start"?: string
                  }
                  Update: {
                    "hits"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"signup_attempts": {
                  Row: {
                    "created_at": string,"domain": string,"email": string,"id": number,"ip_address": string | null,"outcome": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"domain": string,"email": string,"id"?: never,"ip_address"?: string | null,"outcome": string,"reason": string
                  }
                  Update: {
                    "created_at"?: string,"domain"?: string,"email"?: string,"id"?: never,"ip_address"?: string | null,"outcome"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"students": {
                  Row: {
                    "barcode_value": string,"created_at": string,"created_by": string | null,"deleted_at": string | null,"email": string | null,"first_name": string,"grade": string | null,"guardian_email": string | null,"guardian_name": string | null,"guardian_phone": string | null,"id": string,"last_name": string,"notes": string | null,"organization_id": string,"preferred_name": string | null,"status": Database["public"]['Enums']["student_status"],"student_code": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "barcode_value": string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"email"?: string | null,"first_name": string,"grade"?: string | null,"guardian_email"?: string | null,"guardian_name"?: string | null,"guardian_phone"?: string | null,"id"?: string,"last_name": string,"notes"?: string | null,"organization_id": string,"preferred_name"?: string | null,"status"?: Database["public"]['Enums']["student_status"],"student_code": string,"updated_at"?: string
                  }
                  Update: {
                    "barcode_value"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"email"?: string | null,"first_name"?: string,"grade"?: string | null,"guardian_email"?: string | null,"guardian_name"?: string | null,"guardian_phone"?: string | null,"id"?: string,"last_name"?: string,"notes"?: string | null,"organization_id"?: string,"preferred_name"?: string | null,"status"?: Database["public"]['Enums']["student_status"],"student_code"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "students_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_plans": {
                  Row: {
                    "annual_price_cents": number | null,"created_at": string,"currency": string,"description": string,"features": (string)[],"id": string,"is_active": boolean,"is_featured": boolean,"member_limit": number | null,"monthly_price_cents": number | null,"name": string,"organization_limit": number | null,"promo_annual_price_cents": number | null,"promo_ends_at": string | null,"promo_label": string | null,"promo_monthly_price_cents": number | null,"sort": number,"square_plan_id": string | null,"square_synced_at": string | null,"square_variations": NonNullable<Json>,"trial_days": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "annual_price_cents"?: number | null,"created_at"?: string,"currency"?: string,"description"?: string,"features"?: (string)[],"id"?: string,"is_active"?: boolean,"is_featured"?: boolean,"member_limit"?: number | null,"monthly_price_cents"?: number | null,"name": string,"organization_limit"?: number | null,"promo_annual_price_cents"?: number | null,"promo_ends_at"?: string | null,"promo_label"?: string | null,"promo_monthly_price_cents"?: number | null,"sort"?: number,"square_plan_id"?: string | null,"square_synced_at"?: string | null,"square_variations"?: NonNullable<Json>,"trial_days"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "annual_price_cents"?: number | null,"created_at"?: string,"currency"?: string,"description"?: string,"features"?: (string)[],"id"?: string,"is_active"?: boolean,"is_featured"?: boolean,"member_limit"?: number | null,"monthly_price_cents"?: number | null,"name"?: string,"organization_limit"?: number | null,"promo_annual_price_cents"?: number | null,"promo_ends_at"?: string | null,"promo_label"?: string | null,"promo_monthly_price_cents"?: number | null,"sort"?: number,"square_plan_id"?: string | null,"square_synced_at"?: string | null,"square_variations"?: NonNullable<Json>,"trial_days"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"subscriptions": {
                  Row: {
                    "billing_interval": string | null,"canceled_date": string | null,"card_brand": string | null,"card_exp": string | null,"card_last4": string | null,"created_at": string,"currency": string | null,"current_period_end": string | null,"last_synced_at": string | null,"organization_id": string,"past_due_since": string | null,"plan_id": string | null,"price_cents": number | null,"promo": boolean,"square_card_id": string | null,"square_customer_id": string | null,"square_subscription_id": string | null,"square_variation_id": string | null,"start_date": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_interval"?: string | null,"canceled_date"?: string | null,"card_brand"?: string | null,"card_exp"?: string | null,"card_last4"?: string | null,"created_at"?: string,"currency"?: string | null,"current_period_end"?: string | null,"last_synced_at"?: string | null,"organization_id": string,"past_due_since"?: string | null,"plan_id"?: string | null,"price_cents"?: number | null,"promo"?: boolean,"square_card_id"?: string | null,"square_customer_id"?: string | null,"square_subscription_id"?: string | null,"square_variation_id"?: string | null,"start_date"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "billing_interval"?: string | null,"canceled_date"?: string | null,"card_brand"?: string | null,"card_exp"?: string | null,"card_last4"?: string | null,"created_at"?: string,"currency"?: string | null,"current_period_end"?: string | null,"last_synced_at"?: string | null,"organization_id"?: string,"past_due_since"?: string | null,"plan_id"?: string | null,"price_cents"?: number | null,"promo"?: boolean,"square_card_id"?: string | null,"square_customer_id"?: string | null,"square_subscription_id"?: string | null,"square_variation_id"?: string | null,"start_date"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "subscription_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"user_profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string,"id": string,"phone": string | null,"terms_accepted_at": string | null,"terms_version": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string,"id": string,"phone"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"phone"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "absence_check_code":
{ Args: { "code": string,"form_slug": string }; Returns: string
                           },
"absence_form_public":
{ Args: { "form_slug": string }; Returns: Json
                           },
"absence_search_students":
{ Args: { "org": string,"q": string }; Returns: Json
                           },
"accept_invite":
{ Args: { "token": string }; Returns: string
                           },
"admin_billing_list":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_error_summary":
{ Args: { "days"?: number }; Returns: Json
                           },
"admin_mark_spam":
{ Args: { "block_domain"?: boolean,"org": string }; Returns: Json
                           },
"admin_security_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_set_billing":
{ Args: { "exempt": boolean,"org": string,"trial_ends": string }; Returns: undefined
                           },
"admin_set_organization_status":
{ Args: { "new_status": Database["public"]['Enums']["approval_status"],"org": string,"reason"?: string }; Returns: Json
                           },
"admin_update_security":
{ Args: { "require_admin_mfa": boolean,"signup_domain_daily_limit": number,"signup_ip_daily_limit": number,"signups_enabled": boolean }; Returns: undefined
                           },
"attendance_grid":
{ Args: { "class": string,"from_date": string,"org": string,"to_date": string }; Returns: Json
                           },
"attendance_history":
{ Args: { "change_source"?: string,"class"?: string,"from_date": string,"org": string,"overall_only"?: boolean,"page"?: number,"page_size"?: number,"search"?: string,"to_date": string }; Returns: Json
                           },
"billing_caller_context":
{ Args: { "org": string }; Returns: Json
                           },
"billing_overview":
{ Args: { "org": string }; Returns: Json
                           },
"check_in_out":
{ Args: { "class"?: string,"client_event_id"?: string,"code": string,"direction": string,"occurred_at"?: string,"org": string,"source"?: string }; Returns: Json
                           },
"create_attendance_session":
{ Args: { "class"?: string,"org": string,"session_date": string }; Returns: string
                           },
"create_invite":
{ Args: { "invite_email": string,"invite_role": Database["public"]['Enums']["org_role"],"org": string }; Returns: Json
                           },
"create_kiosk_pairing":
{ Args: { "device_name": string,"kiosk": string }; Returns: Json
                           },
"dashboard_summary":
{ Args: { "day": string,"org": string }; Returns: Json
                           },
"delete_attendance_session":
{ Args: { "session": string }; Returns: undefined
                           },
"duplicate_class":
{ Args: { "class": string,"include_students"?: boolean,"new_name": string }; Returns: string
                           },
"get_absence_form":
{ Args: { "org": string }; Returns: Json
                           },
"get_invite":
{ Args: { "token": string }; Returns: Json
                           },
"get_my_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"import_students":
{ Args: { "create_classes"?: boolean,"file_name": string,"mode": string,"org": string,"rows": Json }; Returns: Json
                           },
"kiosk_activity":
{ Args: { "kiosk"?: string,"max_rows"?: number,"org": string }; Returns: Json
                           },
"kiosk_check_pin":
{ Args: { "pin": string,"token": string }; Returns: boolean
                           },
"kiosk_claim_pairing":
{ Args: { "code": string,"user_agent"?: string }; Returns: string
                           },
"kiosk_device_config":
{ Args: { "token": string }; Returns: Json
                           },
"kiosk_overview":
{ Args: { "org": string }; Returns: Json
                           },
"kiosk_scan":
{ Args: { "at_time"?: string,"client_event": string,"code": string,"direction": string,"token": string }; Returns: Json
                           },
"kiosk_unpair":
{ Args: { "token": string }; Returns: undefined
                           },
"list_absences":
{ Args: { "class"?: string,"from_date"?: string,"org": string,"page"?: number,"page_size"?: number,"search"?: string,"status_filter"?: string,"to_date"?: string }; Returns: Json
                           },
"pair_kiosk_device":
{ Args: { "device_name": string,"kiosk": string,"user_agent"?: string }; Returns: string
                           },
"public_plans":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rate_limit_hit":
{ Args: { "bucket": string,"max_hits": number,"window_seconds": number }; Returns: boolean
                           },
"record_absence":
{ Args: { "details"?: string,"from_date": string,"org": string,"reason": string,"student": string,"to_date": string }; Returns: Json
                           },
"regenerate_absence_code":
{ Args: { "org": string }; Returns: string
                           },
"register_organization":
{ Args: { "registration": Json }; Returns: string
                           },
"remove_member":
{ Args: { "member": string }; Returns: undefined
                           },
"report":
{ Args: { "kind": string,"org": string,"params"?: Json }; Returns: Json
                           },
"review_absence":
{ Args: { "new_status": Database["public"]['Enums']["absence_status"],"note"?: string,"submission": string }; Returns: Json
                           },
"revoke_invite":
{ Args: { "invite": string }; Returns: undefined
                           },
"revoke_kiosk_device":
{ Args: { "device": string }; Returns: undefined
                           },
"set_attendance":
{ Args: { "new_status": Database["public"]['Enums']["attendance_status"],"note"?: string,"reason"?: string,"session": string,"student_ids": (string)[],"update_note"?: boolean }; Returns: number
                           },
"set_kiosk_pin":
{ Args: { "kiosk": string,"pin": string }; Returns: undefined
                           },
"submit_absence":
{ Args: { "ip"?: string,"org": string,"payload": Json }; Returns: Json
                           },
"undo_check_out":
{ Args: { "reason"?: string,"session": string,"student": string }; Returns: undefined
                           },
"update_absence":
{ Args: { "new_details": string,"new_end": string,"new_reason": string,"new_start": string,"submission": string }; Returns: Json
                           },
"update_absence_form":
{ Args: { "org": string,"patch": Json }; Returns: Json
                           },
"update_member":
{ Args: { "member": string,"new_role": Database["public"]['Enums']["org_role"],"new_status": Database["public"]['Enums']["member_status"] }; Returns: undefined
                           }
          }
          Enums: {
            "absence_status": "pending"|"approved"|"rejected","approval_status": "pending"|"approved"|"denied"|"suspended","attendance_status": "present"|"late"|"absent"|"not_checked_in","member_status": "active"|"disabled","org_role": "viewer"|"staff"|"admin"|"owner","student_status": "active"|"inactive"|"archived"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "absence_status": ["pending", "approved", "rejected"],"approval_status": ["pending", "approved", "denied", "suspended"],"attendance_status": ["present", "late", "absent", "not_checked_in"],"member_status": ["active", "disabled"],"org_role": ["viewer", "staff", "admin", "owner"],"student_status": ["active", "inactive", "archived"]
          }
        }
} as const
