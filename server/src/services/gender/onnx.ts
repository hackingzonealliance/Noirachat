import { GenderProvider, GenderInference, GenderProviderError } from "./provider";

export type ClassifierKind = "insightface" | "googlenet";

export interface OnnxProviderOptions {
  modelDir: string;
  detectorFile?: string;
  classifierFile?: string;
  classifierKind?: ClassifierKind;
  detectorWidth?: number;
  detectorHeight?: number;
  scoreThreshold?: number;
  iouThreshold?: number;
  minFaceArea?: number;
  cropPadding?: number;
  classOrder?: readonly ["male", "female"] | readonly ["female", "male"];
}

/**
 * Gender inference is intentionally disabled in this lightweight deployment.
 * The service falls back to the mock provider when this provider is selected.
 */
export class OnnxGenderProvider implements GenderProvider {
  readonly name = "onnx-disabled";
  constructor(_options: OnnxProviderOptions) {}
  async init(): Promise<void> {
    throw new GenderProviderError("Gender inference is disabled in this deployment");
  }
  isReady(): boolean { return false; }
  async infer(_image: Buffer): Promise<GenderInference> {
    return { gender: "unknown", confidence: 0, faceCount: 0, provider: this.name, latencyMs: 0 };
  }
  async dispose(): Promise<void> {}
}
