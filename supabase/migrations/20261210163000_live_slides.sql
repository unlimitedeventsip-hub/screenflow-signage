create table public.screen_live_slides (
 screen_id uuid primary key references public.screens(id) on delete cascade,
 asset_id uuid references public.assets(id) on delete set null,
 updated_at timestamptz not null default now()
);
alter table public.screen_live_slides enable row level security;
revoke all on public.screen_live_slides from public, anon, authenticated;
grant select,insert,update on public.screen_live_slides to authenticated;
create policy live_slide_admin on public.screen_live_slides for all to authenticated
 using ((select public.is_signage_admin())) with check ((select public.is_signage_admin()));
create schema if not exists screenflow_private;
revoke all on schema screenflow_private from public, anon, authenticated;
create function screenflow_private.stamp_live_slide() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.asset_id is not null and not exists(select 1 from public.assets a where a.id=new.asset_id and a.kind='image' and a.enabled)
 then raise exception 'Select an enabled image'; end if;
 new.updated_at:=now(); return new;
end; $$;
revoke all on function screenflow_private.stamp_live_slide() from public,anon,authenticated;
create trigger stamp_live_slide before insert or update on public.screen_live_slides for each row execute function screenflow_private.stamp_live_slide();
-- Read-only capability scoped to the existing random player public_id, just like get_screen_manifest.
create function public.get_screen_live_slide(p_public_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('asset_id',a.id,'storage_path',a.storage_path,
 'expires_at',l.updated_at+interval '4 hours')
 from public.screens s join public.screen_live_slides l on l.screen_id=s.id
 join public.assets a on a.id=l.asset_id
 where s.public_id=p_public_id and a.kind='image' and a.enabled
 and l.updated_at+interval '4 hours'>now();
$$;
revoke all on function public.get_screen_live_slide(uuid) from public,anon,authenticated;
grant execute on function public.get_screen_live_slide(uuid) to anon,authenticated;
-- Broadcast carries no trusted data; clients fetch the authoritative read-only RPC.
create function screenflow_private.notify_live_slide() returns trigger
language plpgsql security definer set search_path='' as $$
declare public_screen uuid;
begin
 select s.public_id into public_screen from public.screens s where s.id=new.screen_id;
 if public_screen is not null then
  begin
   perform realtime.send('{}'::jsonb,'changed','screenflow-live:'||public_screen::text,false);
  exception when others then raise warning 'ScreenFlow live notification unavailable';
  end;
 end if;
 return new;
end; $$;
revoke all on function screenflow_private.notify_live_slide() from public,anon,authenticated;
create trigger notify_live_slide after insert or update on public.screen_live_slides for each row execute function screenflow_private.notify_live_slide();
