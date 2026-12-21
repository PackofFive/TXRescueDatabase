-- Record shelter tag transfers with the custody ledger's existing transfer event type.
do $migration$
declare
  definition text := pg_get_functiondef('public.complete_shelter_tag_transfer(uuid,uuid,uuid)'::regprocedure);
  old_event text := 'v_offer.animal_id, ''shelter_transfer_in'', p_rescue_org_id, p_user_id, v_completed_at';
  new_event text := 'v_offer.animal_id, ''transfer'', p_rescue_org_id, p_user_id, v_completed_at';
begin
  if strpos(definition, new_event) > 0 then return; end if;
  if strpos(definition, old_event) = 0 then
    raise exception 'Unexpected shelter tag transfer custody event definition';
  end if;
  execute replace(definition, old_event, new_event);
end
$migration$;
