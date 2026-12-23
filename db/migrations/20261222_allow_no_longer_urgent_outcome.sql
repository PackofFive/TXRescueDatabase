-- Extend the existing outcome rules without changing the outcomes it already allows.
DO $migration$
DECLARE
  outcome_check text;
BEGIN
  LOCK TABLE public.animal_outcomes IN ACCESS EXCLUSIVE MODE;

  SELECT pg_get_expr(conbin, conrelid)
    INTO STRICT outcome_check
  FROM pg_constraint
  WHERE conrelid = 'public.animal_outcomes'::regclass
    AND conname = 'animal_outcomes_outcome_type_check'
    AND contype = 'c';

  IF position(quote_literal('no_longer_urgent') IN outcome_check) = 0 THEN
    ALTER TABLE public.animal_outcomes
      DROP CONSTRAINT animal_outcomes_outcome_type_check;

    EXECUTE format(
      'ALTER TABLE public.animal_outcomes ADD CONSTRAINT animal_outcomes_outcome_type_check CHECK ((%s) OR outcome_type = %L)',
      outcome_check,
      'no_longer_urgent'
    );
  END IF;
END;
$migration$;
