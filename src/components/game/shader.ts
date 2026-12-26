import { useEffect, useMemo } from "react";
import { ShaderMaterial, type IUniform, type ShaderMaterialParameters } from "three";

/**
 * Build a ShaderMaterial once and hand back the live instance.
 *
 * Passing `uniforms` to a `<shaderMaterial>` element copies the uniform
 * wrappers, so later `uniform.value = x` writes land on an object the GPU never
 * reads. Owning the material means every write goes to the real thing.
 */
export function useShader<U extends Record<string, IUniform>>(
  make: () => ShaderMaterialParameters & { uniforms: U },
  deps: unknown[] = [],
): ShaderMaterial & { uniforms: U } {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mat = useMemo(() => new ShaderMaterial(make()) as ShaderMaterial & { uniforms: U }, deps);
  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}
