-- Use the neutral placement value until the receiving rescue selects a placement.
do $migration$
declare
  definition text := pg_get_functiondef('public.complete_shelter_tag_transfer(uuid,uuid,uuid)'::regprocedure);
  old_placement text := 'placement = null,';
  new_placement text := 'placement = ''other'',';
begin
  if strpos(definition, new_placement) > 0 then return; end if;
  if strpos(definition, old_placement) = 0 then
    raise exception 'Unexpected shelter tag transfer placement definition';
  end if;
  execute replace(definition, old_placement, new_placement);
end
$migration$;
