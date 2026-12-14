import type { SessionManager, SessionState } from "../auth/session-manager";
import {
  ReferenceManagement,
  type ReferenceScope,
} from "./reference-management";
import { VersionedSettings } from "./versioned-settings";
import {
  ClassificationRuleSaveSchema,
  type ClassificationRule,
  type ClassificationRuleSave,
} from "@account-book/contracts";
import {
  SourceMappingSaveSchema,
  type SourceMapping,
  type SourceMappingSave,
} from "@account-book/contracts";

/** 관리 초안·고정 생성 키는 같은 계정의 일시적인 화면 이탈에도 메모리에만 보존한다. */
export class ReferenceWorkspace {
  private owner: string | null = null;
  private models = new Map<ReferenceScope, ReferenceManagement>();
  private mappings: VersionedSettings<SourceMapping, SourceMappingSave> | null =
    null;
  private rules: VersionedSettings<
    ClassificationRule,
    ClassificationRuleSave
  > | null = null;
  public constructor(
    private readonly manager: SessionManager,
    private readonly uuid: () => string,
  ) {}
  public acceptSession(session: SessionState) {
    if (session.status === "ready") {
      if (this.owner !== session.userId) this.dispose();
      this.owner = session.userId;
    } else if (!["verifying", "unavailable"].includes(session.status))
      this.dispose();
  }
  public get(scope: ReferenceScope) {
    if (!this.owner) throw new Error("REFERENCE_SESSION_REQUIRED");
    let model = this.models.get(scope);
    if (!model) {
      model = new ReferenceManagement(this.manager, scope, this.uuid);
      this.models.set(scope, model);
    }
    return model;
  }
  public sourceMappings() {
    if (!this.owner) throw new Error("REFERENCE_SESSION_REQUIRED");
    return (this.mappings ??= new VersionedSettings(
      () => this.manager.sourceMappings(),
      (draft) => this.manager.saveSourceMapping(draft),
      SourceMappingSaveSchema,
    ));
  }
  public classificationRules() {
    if (!this.owner) throw new Error("REFERENCE_SESSION_REQUIRED");
    return (this.rules ??= new VersionedSettings(
      () => this.manager.classificationRules(),
      (draft) => this.manager.saveClassificationRule(draft),
      ClassificationRuleSaveSchema,
    ));
  }
  /** 계정 전환/로그아웃에서는 늦은 응답을 차단하고 모든 초안 참조를 버린다. */
  public dispose() {
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
    this.mappings?.dispose();
    this.mappings = null;
    this.rules?.dispose();
    this.rules = null;
    this.owner = null;
  }
}
