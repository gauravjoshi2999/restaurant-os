-- Recovery-gated candidate; install after property_public_presence_candidate.sql.
-- Common public projection; only owner/admin can inspect unpublished offers.
CREATE FUNCTION private.bite_stay_offer_projection_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer,p_preview boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
BEGIN
 IF p_preview IS NULL OR (p_preview AND p_property IS NULL) OR p_departure-p_arrival IS NULL OR p_departure-p_arrival NOT BETWEEN 1 AND 30 OR p_adults IS NULL OR p_adults NOT BETWEEN 1 AND 20 OR p_children IS NULL OR p_children NOT BETWEEN 0 AND 20 THEN
 RAISE EXCEPTION 'Choose dates for 1–30 nights and valid guest counts' USING errcode='22023'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(offers) ORDER BY offers.name,offers.property_id,offers.room_type) FROM (
 SELECT p.id AS property_id,p.name,p.address,o.room_type,o.nightly_rate
 FROM private.bite_public_room_types o JOIN public.bite_properties p ON p.id=o.property_id
 WHERE (p_property IS NULL OR p.id=p_property)
 AND p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[]
 AND CASE WHEN p_preview THEN private.bite_hotel_listing_ready_v1(p.id) ELSE private.bite_hotel_public_listing_enabled_v1(p.id) END
 AND p_arrival BETWEEN (now() AT TIME ZONE p.timezone)::date AND (now() AT TIME ZONE p.timezone)::date+365
 AND EXISTS(SELECT 1 FROM private.bite_public_free_rooms(p,o.room_type,p_arrival,p_departure,p_adults,p_children))
 ORDER BY p.name,p.id,o.room_type LIMIT 100
 ) offers),'[]'::jsonb);
END $f$;
REVOKE ALL ON FUNCTION private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
DO $p$ DECLARE original text; BEGIN
 SELECT pg_get_functiondef('private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure) INTO original;
 IF position('private.bite_hotel_public_listing_enabled_v1(p.id)' in original)=0 OR position('private.bite_public_free_rooms(p,o.room_type,p_arrival,p_departure,p_adults,p_children)' in original)=0 OR position('order by p.name,p.id,o.room_type limit 100' in original)=0 THEN RAISE EXCEPTION 'Public search compatibility changed'; END IF;
END $p$;
CREATE OR REPLACE FUNCTION private.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN RETURN private.bite_stay_offer_projection_v1(NULL,p_arrival,p_departure,p_adults,p_children,false); END $f$;
CREATE FUNCTION private.bite_public_target_stay_offers_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN IF p_property IS NULL THEN RAISE EXCEPTION 'Choose a hotel' USING errcode='22023'; END IF;
 RETURN private.bite_stay_offer_projection_v1(p_property,p_arrival,p_departure,p_adults,p_children,false); END $f$;
CREATE FUNCTION private.bite_owner_stay_preview_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF auth.uid() IS NULL OR NOT (coalesce(public.is_platform_admin(),false) OR coalesce(private.bite_property_role(p_property)='owner',false)) THEN RAISE EXCEPTION 'Hotel preview access denied' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bite_properties p WHERE p.id=p_property AND p.business_type IN ('hotel','hybrid')) THEN RAISE EXCEPTION 'Hotel preview unavailable' USING errcode='22023'; END IF;
 RETURN jsonb_build_object('version',1,'property_id',p_property,'published',private.bite_hotel_public_listing_enabled_v1(p_property),'offers',private.bite_stay_offer_projection_v1(p_property,p_arrival,p_departure,p_adults,p_children,true));
END $f$;
REVOKE ALL ON FUNCTION private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),private.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) TO authenticated;
-- PostgreSQL 17 pre-bound SQL bodies resolve the narrowly granted private
-- functions at installation. Anonymous execution does not require USAGE on
-- the private schema, nor a public SECURITY DEFINER function.
CREATE OR REPLACE FUNCTION public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
RETURN private.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children);
REVOKE ALL ON FUNCTION public.bite_public_stay_availability(date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_public_stay_availability(date,date,integer,integer) TO anon,authenticated;
CREATE FUNCTION public.bite_public_target_stay_offers_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
RETURN private.bite_public_target_stay_offers_v1(p_property,p_arrival,p_departure,p_adults,p_children);
CREATE FUNCTION public.bite_owner_stay_preview_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_owner_stay_preview_v1(p_property,p_arrival,p_departure,p_adults,p_children) $f$;
REVOKE ALL ON FUNCTION public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) TO authenticated;
-- Same-name matching is review-only: never link, assign an owner, or publish automatically.
CREATE FUNCTION private.bite_admin_outlet_mapping_review_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Super Admin required' USING errcode='42501'; END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Restaurant mapping not applicable' USING errcode='22023'; END IF;
 RETURN jsonb_build_object('version',1,'property_id',p.id,'outlet_count',(SELECT count(*) FROM public.bite_property_outlets WHERE property_id=p.id),
 'candidates',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.name,t.id) FROM (
 SELECT r.id,r.name,EXISTS(SELECT 1 FROM public.bite_property_outlets o WHERE o.restaurant_id=r.id) AS already_linked,
 EXISTS(SELECT 1 FROM public.bite_property_members m JOIN public.restaurant_members rm ON rm.restaurant_id=r.id AND rm.user_id=m.user_id AND rm.role='owner' WHERE m.property_id=p.id AND m.active AND m.role='owner') AS shared_active_owner
 FROM public.restaurants r WHERE lower(btrim(r.name))=lower(btrim(p.name)) ORDER BY r.name,r.id LIMIT 25
 ) t),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION private.bite_admin_outlet_mapping_review_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_admin_outlet_mapping_review_v1(uuid) TO authenticated;
CREATE FUNCTION public.bite_admin_outlet_mapping_review_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_admin_outlet_mapping_review_v1(p_property) $f$;
REVOKE ALL ON FUNCTION public.bite_admin_outlet_mapping_review_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_admin_outlet_mapping_review_v1(uuid) TO authenticated;
