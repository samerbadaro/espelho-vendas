// Funções ligadas no Console (134 e 143): o que está desligado some da tela, até para o administrador da empresa.
import { useEffect, useState } from 'react';
import { supabase } from './dados';
import { useMarca, type Marca } from './ui';

export interface IncorporadoraResumo { id: string; slug: string; nome: string }
export interface MinhaIncorporadora extends IncorporadoraResumo { modulos: string[]; outro_endereco: boolean; vinculos: IncorporadoraResumo[]; endereco: { slug: string; nome: string } | null }

/** Ligada neste empreendimento? Sem lista gravada = sem restrição; lista vazia = tudo desligado. */
export const funcaoLigada = (marca: Marca, codigo: string) => !Array.isArray(marca.modulos_contratados) || marca.modulos_contratados.includes(codigo);
export function useFuncao(codigo: string) {
  const { marca } = useMarca();
  return funcaoLigada(marca, codigo);
}

/** Incorporadora de quem entrou (134): funções da empresa e se o endereço é de outra incorporadora. */
export function useMinhaIncorporadora() {
  const [inc, setInc] = useState<MinhaIncorporadora | null>(null);
  useEffect(() => {
    supabase.rpc('minha_incorporadora').then(({ data, error }) => { if (!error && data) setInc(data as MinhaIncorporadora); });
  }, []);
  return inc;
}
