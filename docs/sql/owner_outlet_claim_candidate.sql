-- Review-only candidate; use the existing property-scoped support queue.
-- A claim is a request for human verification, never an ownership grant or publication.
CREATE FUNCTION private.bite_outlet_claim_status_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;t public.owner_support_tickets;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Active property Owner required' USING errcode='42501';END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Outlet claim not applicable' USING errcode='22023';END IF;
 SELECT * INTO t FROM public.owner_support_tickets s WHERE s.property_id=p_property AND s.owner_id=auth.uid() AND s.restaurant_id IS NULL AND s.category='Other' AND s.subject='Existing restaurant ownership review' AND s.message='Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' ORDER BY (s.status IN ('Open','In Progress')) DESC,s.created_at DESC,s.id DESC LIMIT 1;
 RETURN jsonb_build_object('version',1,'property_id',p_property,'linked',EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property),'ticket_id',t.id,'status',t.status,'updated_at',t.updated_at);
END $f$;
CREATE FUNCTION private.bite_request_outlet_claim_v1(p_property uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;t public.owner_support_tickets;result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Active property Owner required' USING errcode='42501';END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'Request ID required' USING errcode='22023';END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 IF NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Property access changed' USING errcode='42501';END IF;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Outlet claim not applicable' USING errcode='22023';END IF;
 -- A reused key must still refer to this exact owner, property and claim payload.
 SELECT * INTO t FROM public.owner_support_tickets WHERE id=p_request;
 IF FOUND THEN
  IF t.property_id IS DISTINCT FROM p_property OR t.owner_id IS DISTINCT FROM auth.uid() OR t.restaurant_id IS NOT NULL OR t.category<>'Other' OR t.subject<>'Existing restaurant ownership review' OR t.message<>'Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' THEN RAISE EXCEPTION 'Request ID already used for another operation' USING errcode='22023';END IF;
  RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',t.id,'status',t.status,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property) THEN RAISE EXCEPTION 'Outlet already linked; use existing support' USING errcode='22023';END IF;
 SELECT * INTO t FROM public.owner_support_tickets s WHERE s.property_id=p_property AND s.owner_id=auth.uid() AND s.restaurant_id IS NULL AND s.category='Other' AND s.subject='Existing restaurant ownership review' AND s.message='Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' AND s.status IN ('Open','In Progress') ORDER BY s.created_at DESC,s.id DESC LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',t.id,'status',t.status,'replayed',true);END IF;
 result:=public.bite_create_owner_support_ticket(p_property,NULL,'Other','Existing restaurant ownership review','Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.',p_request);
 RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',result->>'id','status',result->>'status','replayed',false);
END $f$;
REVOKE ALL ON FUNCTION private.bite_outlet_claim_status_v1(uuid),private.bite_request_outlet_claim_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_outlet_claim_status_v1(uuid),private.bite_request_outlet_claim_v1(uuid,uuid) TO authenticated;
CREATE FUNCTION public.bite_outlet_claim_status_v1(p_property uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_outlet_claim_status_v1(p_property) $f$;
CREATE FUNCTION public.bite_request_outlet_claim_v1(p_property uuid,p_request uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_request_outlet_claim_v1(p_property,p_request) $f$;
REVOKE ALL ON FUNCTION public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid) TO authenticated;
