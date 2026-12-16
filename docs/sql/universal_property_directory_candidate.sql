-- REVIEW CANDIDATE ONLY. No migration or production activation.
-- Property identity is canonical; the existing restaurant directory and review remain unchanged.
-- No guest, staff, auth profile, payment, private address or document data is projected.
CREATE OR REPLACE FUNCTION private.bite_admin_property_directory_v1(p_type text, p_search text, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_platform_admin(),false) THEN
  RAISE EXCEPTION 'Super Admin access required' USING errcode='42501';
 END IF;
 IF p_type IS NULL OR p_type NOT IN ('all','restaurant','hotel','hybrid')
    OR p_search IS NULL OR char_length(p_search)>120 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
  RAISE EXCEPTION 'Invalid property directory filter' USING errcode='22023';
 END IF;
 WITH matching AS (
  SELECT p.id,p.name,p.business_type,p.created_at
  FROM public.bite_properties p
  WHERE (p_type='all' OR p.business_type=p_type)
    AND (btrim(p_search)='' OR position(lower(btrim(p_search)) in lower(p.name))>0)
 ), paged AS (
  SELECT * FROM matching ORDER BY created_at DESC,id LIMIT 25 OFFSET p_offset
 ), projected AS (
  SELECT p.id,p.name,p.business_type,p.created_at,
    (SELECT count(*) FROM public.bite_property_members m WHERE m.property_id=p.id AND m.role='owner' AND m.active IS TRUE) AS active_owner_count,
    (SELECT count(*) FROM public.bite_property_outlets o WHERE o.property_id=p.id) AS outlet_count,
    (SELECT count(*) FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
       WHERE o.property_id=p.id AND public.is_restaurant_public(r.id)) AS published_outlet_count,
    (SELECT count(*) FROM private.bite_public_room_types rt WHERE rt.property_id=p.id) AS configured_public_room_types,
    coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id) FROM
      (SELECT r.id,r.name,r.onboarding_status,public.is_restaurant_public(r.id) AS published
       FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
       WHERE o.property_id=p.id ORDER BY r.name,r.id LIMIT 25) a),'[]'::jsonb) AS outlets
  FROM paged p
 )
 SELECT jsonb_build_object(
   'rows',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC,a.id) FROM projected a),'[]'::jsonb),
   'total_count',(SELECT count(*) FROM matching),
   'checked_at',now()) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.bite_admin_property_directory_v1(text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_admin_property_directory_v1(text,text,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.bite_admin_property_directory_v1(p_type text,p_search text,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.bite_admin_property_directory_v1(p_type,p_search,p_offset)
$$;
REVOKE ALL ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) TO authenticated;
