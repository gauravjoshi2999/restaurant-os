-- New scoped assertions, executed 2026-12-08 on synthetic Recovery Lab PG17.12.
-- Requires the scratch fixture described in Growth Master Tracker; NOT production.
BEGIN;
CREATE FUNCTION bite_478qa_pub.qa_assert(v boolean,n text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %',n; END IF; END $f$;
GRANT EXECUTE ON FUNCTION bite_478qa_pub.qa_assert(boolean,text) TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_properties)=3,'own properties');
SELECT bite_478qa_pub.qa_assert(jsonb_array_length(bite_478qa_pub.bite_owner_context())=3,'context');
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_properties WHERE business_type='hotel' AND 'hotel_rooms'=ANY(capabilities) AND NOT 'restaurant_pos'=ANY(capabilities))=1,'hotel modules');
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_properties WHERE business_type='restaurant' AND 'restaurant_pos'=ANY(capabilities) AND NOT 'hotel_rooms'=ANY(capabilities))=1,'restaurant modules');
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_properties WHERE business_type='hybrid' AND 'restaurant_pos'=ANY(capabilities) AND 'hotel_rooms'=ANY(capabilities))=1,'hybrid modules');
SELECT bite_478qa_pub.qa_assert(bite_478qa_pub.bite_create_property('QA Hotel','hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')=(SELECT id FROM bite_478qa_pub.bite_properties WHERE name='QA Hotel'),'replay');
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_property_audit WHERE action='create_property')=3,'audit exactly once');
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_properties)=0,'cross tenant properties');
SELECT bite_478qa_pub.qa_assert(jsonb_array_length(bite_478qa_pub.bite_owner_context())=0,'cross tenant context');
SELECT bite_478qa_pub.qa_assert((SELECT count(*) FROM bite_478qa_pub.bite_property_audit)=0,'cross tenant audit');
RESET ROLE;
SELECT bite_478qa_pub.qa_assert(NOT has_function_privilege('anon','bite_478qa_pub.bite_create_property(text,text,uuid)','execute'),'anonymous denied');
SELECT bite_478qa_pub.qa_assert(NOT has_table_privilege('authenticated','bite_478qa_pub.bite_properties','INSERT,UPDATE,DELETE'),'direct writes denied');
ROLLBACK;
SELECT 'G04_NATIVE_12_PASS' AS result;
