-- 080: a pasta do 2º proponente fica liberada para leitura com IA quando a proposta está aprovada.
-- O resultado vem na mensagem do erro final ("RESULTADO: ...") e tudo é desfeito.
do $$
declare p uuid; p2 uuid; r text := '';
begin
  select id, pasta_id into p, p2 from propostas where status = 'aprovada' and pasta_id is not null limit 1;
  select id into p2 from pastas where id not in (select pasta_id from propostas where pasta_id is not null and status = 'aprovada') limit 1;
  r := r || format(E'\n%s pasta sem proposta aprovada continua bloqueada', case when not contrato_liberado(p2) then 'OK    ' else 'FALHOU' end);
  alter table propostas disable trigger user;
  update propostas set pasta2_id = p2 where id = p;
  alter table propostas enable trigger user;
  r := r || format(E'\n%s pasta do 2º proponente liberada', case when contrato_liberado(p2) then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
