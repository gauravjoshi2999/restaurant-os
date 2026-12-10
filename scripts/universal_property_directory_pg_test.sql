-- Isolated PostgreSQL ONLY; never run on production.
-- A narrow fixture matching the production column/function contract.
BEGIN;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE TABLE public.bite_properties(id uuid PRIMARY KEY,name text NOT NULL,business_type text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),address text,phone text);
CREATE TABLE public.bite_property_members(property_id uuid,user_id uuid,role text,active boolean);
CREATE TABLE public.bite_property_outlets(property_id uuid,restaurant_id uuid);
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,name text,onboarding_status text,status text,is_published boolean,phone text);
CREATE TABLE private.bite_public_room_types(property_id uuid,room_type text,nightly_rate numeric);
CREATE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT auth.uid()='11111111-1111-4111-8111-111111111111'::uuid $$;
CREATE FUNCTION public.is_restaurant_public(p_restaurant_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND onboarding_status='approved' AND status='Active' AND is_published) $$;
ALTER TABLE public.bite_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bite_property_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bite_property_outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bite_public_room_types ENABLE ROW LEVEL SECURITY;
-- Include the exact staged candidate, not a rewritten test implementation.
\ir ../docs/sql/universal_property_directory_candidate.sql
CREATE FUNCTION pg_temp.assert_true(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF; END $$;
CREATE FUNCTION pg_temp.expect_error(q text,wanted text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=wanted THEN RETURN; END IF; RAISE; END; RAISE EXCEPTION 'Expected SQLSTATE %: %',wanted,q; END $$;
INSERT INTO public.bite_properties(id,name,business_type,address,phone) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Hotel only','hotel','PRIVATE ADDRESS','PRIVATE PHONE'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Restaurant only','restaurant','PRIVATE ADDRESS','PRIVATE PHONE'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Hybrid linked','hybrid','PRIVATE ADDRESS','PRIVATE PHONE'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Hybrid unlinked','hybrid','PRIVATE ADDRESS','PRIVATE PHONE');
INSERT INTO public.bite_property_members VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','owner',true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','staff',true),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222','owner',false);
INSERT INTO public.restaurants VALUES
 ('11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Approved outlet','approved','Active',true,'PRIVATE OUTLET PHONE'),
 ('22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Pending outlet','pending','Lead added',false,'PRIVATE OUTLET PHONE'),
 ('33333333-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Not active outlet','approved','Suspended',true,'PRIVATE OUTLET PHONE');
INSERT INTO public.bite_property_outlets VALUES
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO private.bite_public_room_types VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',1000),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Standard',700);
SELECT pg_temp.assert_true(NOT has_function_privilege('anon','public.bite_admin_property_directory_v1(text,text,integer)','execute'),'anon wrapper denied');
SELECT pg_temp.assert_true(NOT has_function_privilege('anon','private.bite_admin_property_directory_v1(text,text,integer)','execute'),'anon private denied');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('all','',0)$q$,'42501');
SELECT pg_temp.expect_error($q$SELECT private.bite_admin_property_directory_v1('all','',0)$q$,'42501');
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('all','',0)$q$,'42501');
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('all','',0)$q$,'42501');
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('all','',0)->>'total_count')::int=4,'all types including unlinked');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hotel','',0)->>'total_count')::int=1,'hotel only with zero outlets');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hotel','',0)#>>'{rows,0,active_owner_count}')::int=1,'only active owner, not staff');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hotel','',0)#>>'{rows,0,configured_public_room_types}')::int=2,'configured rates independent of publication');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hotel','',0)#>>'{rows,0,outlet_count}')::int=0,'hotel-only not forced to have outlet');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('restaurant','',0)#>>'{rows,0,published_outlet_count}')::int=1,'approved active published outlet');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hybrid','linked',0)->>'total_count')::int=2,'search literal across hybrid');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hybrid','Hybrid linked',0)#>>'{rows,0,published_outlet_count}')::int=0,'pending or inactive outlet not public');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hybrid','Hybrid unlinked',0)#>>'{rows,0,active_owner_count}')::int=0,'inactive owner not counted');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('hybrid','Hybrid unlinked',0)#>>'{rows,0,outlet_count}')::int=0,'unlinked hybrid retained');
SELECT pg_temp.assert_true(public.bite_admin_property_directory_v1('all','',0)::text NOT LIKE '%PRIVATE%','private fixture fields not projected');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('all','%',0)->>'total_count')::int=0,'search wildcard treated literally');
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('invalid','',0)$q$,'22023');
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('all','',-1)$q$,'22023');
SELECT pg_temp.expect_error($q$SELECT public.bite_admin_property_directory_v1('all',repeat('a',121),0)$q$,'22023');
RESET ROLE;
INSERT INTO public.bite_properties(id,name,business_type) SELECT gen_random_uuid(),'New hotel '||n,'hotel' FROM generate_series(1,28) n;
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('all','',0)->>'total_count')::int=32,'new properties visible without a separate registration row');
SELECT pg_temp.assert_true(jsonb_array_length(public.bite_admin_property_directory_v1('all','',0)->'rows')=25,'bounded first page');
SELECT pg_temp.assert_true(jsonb_array_length(public.bite_admin_property_directory_v1('all','',25)->'rows')=7,'second page has remainder');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.bite_admin_property_directory_v1('all','',0)->'rows') a JOIN jsonb_array_elements(public.bite_admin_property_directory_v1('all','',25)->'rows') b ON a->>'id'=b->>'id'),'stable page ordering without duplicate');
SELECT pg_temp.assert_true((public.bite_admin_property_directory_v1('all','',25)->>'total_count')::int=32,'count independent of page');
RESET ROLE;
SELECT 'UNIVERSAL_PROPERTY_DIRECTORY_PASS' AS result;
ROLLBACK;
