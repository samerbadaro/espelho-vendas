#!/usr/bin/env python3
"""Monta instalar_producao.sql: todas as migrações + limpeza + conferência, para o banco NOVO de produção.

Roda inteiro numa transação só (tudo ou nada). Por isso tira os begin/commit das migrações e já cria
status_unidade com a lista completa: o Postgres não deixa usar, na mesma transação, valor incluído com ADD VALUE.
Uso: python3 supabase/producao/montar.py <saida.sql>
"""
import pathlib, re, sys

raiz = pathlib.Path(__file__).resolve().parent
STATUS = ['disponivel', 'reservada', 'proposta_enviada', 'proposta', 'confeccao', 'contrato', 'vendida',
          'bloqueada', 'reserva_tecnica', 'permutante']
arquivos = sorted((raiz.parent / 'migrations').glob('*.sql'))
partes = []
for f in arquivos:
    t = f.read_text(encoding='utf-8').replace('\r\n', '\n')
    t = re.sub(r'(?im)^(begin|commit)\s*;.*$', '', t)
    t = re.sub(r'(?m)^[ \t]*--.*\n', '', t)       # só linhas que são comentário inteiro
    t = re.sub(r'\n{2,}', '\n', t)
    partes.append(f'-- >>> {f.name}\n{t.strip()}\n')
sql = '\n'.join(partes)
sql, n = re.subn(r'create type public\.status_unidade as enum \([^)]*\);',
                 'create type public.status_unidade as enum (' + ', '.join(f"'{s}'" for s in STATUS) + ');', sql)
assert n == 1, 'status_unidade não encontrado'
novos = set(re.findall(r"alter type public\.status_unidade add value if not exists '(\w+)'", sql))
assert novos <= set(STATUS), f'inclua em STATUS: {novos - set(STATUS)}'
tabelas = sys.argv[2] if len(sys.argv) > 2 else '78'
saida = (f'-- INSTALAÇÃO DA PRODUÇÃO (Gestor SV), migrações até {arquivos[-1].name}.\n'
         '-- Rodar UMA vez, no projeto "producao", vazio. Se algo falhar, nada fica gravado.\n'
         "do $$ begin if to_regclass('public.config') is not null then raise exception 'BANCO_JA_INSTALADO'; end if; end $$;\n"
         + sql + '\n-- >>> limpeza\n' + (raiz / 'limpar_instalacao.sql').read_text(encoding='utf-8')
         + '\n' + (raiz / 'conferir.sql').read_text(encoding='utf-8').replace('__TABELAS__', tabelas))
pathlib.Path(sys.argv[1]).write_text(saida, encoding='utf-8')
print(sys.argv[1], len(saida.encode()), 'bytes')
