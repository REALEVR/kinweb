import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addRelative, getTree, remove, savePerson } from "./api";
import type { PersonInput, RelativeInput, RemoveInput } from "./types";

export const TREE_KEY = ["tree"] as const;

export const useTree = (enabled: boolean) =>
  useQuery({ queryKey: TREE_KEY, queryFn: () => getTree(), enabled, placeholderData: (prev) => prev });

const useTreeMutation = <T, R>(fn: (input: T) => Promise<R>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: TREE_KEY }) });
};

export const useSavePerson = () => useTreeMutation((i: PersonInput & { id?: string; isSelf?: boolean }) => savePerson(i));
export const useAddRelative = () => useTreeMutation((i: RelativeInput) => addRelative(i));
export const useRemove = () => useTreeMutation((i: RemoveInput) => remove(i));
