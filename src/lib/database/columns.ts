// Explicit column lists. Never `select('*')`: some columns are not granted to
// anon/authenticated (evidence.storage_path, transactions.reported_by,
// audit_events.actor_id) and `*` would fail with "permission denied".

export const PROFILE_COLUMNS = 'id,email,display_name,role,verification_status,created_at';

export const CAMPAIGN_COLUMNS =
  'id,slug,title,category,summary,description,problem_statement,cover_image_url,organizer_id,organizer_name,organizer_bio,' +
  'organizer_verification,target_amount,token_color,deadline,review_deadline,chain_campaign_id,contract_address,deploy_tx_hash,metadata_hash,' +
  'app_status,network,budget,faq,organizer_key,admin_key,admin_profile_id,featured,created_at,is_demo,sensitive_beneficiary,source_urls';

export const MILESTONE_COLUMNS =
  'id,campaign_id,position,title,description,allocated_amount,beneficiary_label,beneficiary_profile_id,beneficiary_key,evidence_requirements';

export const REVIEWER_PUBLIC_COLUMNS =
  'id,campaign_id,slot,reviewer_profile_id,reviewer_name,reviewer_commitment,status';

export const EVIDENCE_COLUMNS =
  'id,campaign_id,milestone_id,position,file_name,mime_type,size_bytes,sha256,uploaded_by,submission_status,commit_tx_hash,created_at';

/** Service-role only. */
export const EVIDENCE_COLUMNS_WITH_PATH = `${EVIDENCE_COLUMNS},storage_path`;

export const TRANSACTION_COLUMNS =
  'id,campaign_id,milestone_position,tx_hash,circuit_name,operation,confirmation_status,block_height,created_at';

export const AUDIT_EVENT_COLUMNS = 'id,campaign_id,event_type,tx_hash,metadata,created_at';
