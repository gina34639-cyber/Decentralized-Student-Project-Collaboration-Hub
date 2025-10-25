import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV, buffCV, principalCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PROJECT_ID = 101;
const ERR_INVALID_HASH = 102;
const ERR_INVALID_NOTE = 103;
const ERR_INVALID_CATEGORY = 104;
const ERR_NOT_TEAM_MEMBER = 106;
const ERR_ALREADY_LOGGED = 107;
const ERR_CONTRIB_NOT_FOUND = 108;
const ERR_INVALID_VERIFIER = 110;
const ERR_MAX_CONTRIBS_EXCEEDED = 111;
const ERR_PROJECT_NOT_FOUND = 117;
const ERR_VERIFICATION_FAILED = 109;

interface Contrib {
  hash: Uint8Array;
  note: string;
  category: string;
  timestamp: number;
  contributor: string;
  verified: boolean;
  verifCount: number;
  status: boolean;
  metadata: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ContribLoggerMock {
  state: {
    nextContribId: number;
    maxContribsPerProject: number;
    verifThreshold: number;
    authorityContract: string | null;
    contribFee: number;
    contributions: Map<string, Contrib>;
    projectContribs: Map<number, number[]>;
    contribVerifiers: Map<string, string[]>;
    contribsByContributor: Map<string, { projectId: number; contribId: number }[]>;
  } = {
    nextContribId: 0,
    maxContribsPerProject: 1000,
    verifThreshold: 3,
    authorityContract: null,
    contribFee: 10,
    contributions: new Map(),
    projectContribs: new Map(),
    contribVerifiers: new Map(),
    contribsByContributor: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  teamMembers: Map<number, Set<string>> = new Map();
  projects: Set<number> = new Set();
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextContribId: 0,
      maxContribsPerProject: 1000,
      verifThreshold: 3,
      authorityContract: null,
      contribFee: 10,
      contributions: new Map(),
      projectContribs: new Map(),
      contribVerifiers: new Map(),
      contribsByContributor: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.teamMembers = new Map();
    this.projects = new Set();
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (this.state.authorityContract !== null) return { ok: false, value: false };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxContribsPerProject(newMax: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMax <= 0) return { ok: false, value: false };
    this.state.maxContribsPerProject = newMax;
    return { ok: true, value: true };
  }

  setVerifThreshold(newTh: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newTh <= 0 || newTh > 10) return { ok: false, value: false };
    this.state.verifThreshold = newTh;
    return { ok: true, value: true };
  }

  setContribFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newFee < 0) return { ok: false, value: false };
    this.state.contribFee = newFee;
    return { ok: true, value: true };
  }

  submitContrib(
    projectId: number,
    fileHash: Uint8Array,
    note: string,
    category: string,
    metadata: string
  ): Result<number> {
    if (!this.projects.has(projectId)) return { ok: false, value: ERR_PROJECT_NOT_FOUND };
    if (!this.teamMembers.get(projectId)?.has(this.caller)) return { ok: false, value: ERR_NOT_TEAM_MEMBER };
    if (projectId <= 0) return { ok: false, value: ERR_INVALID_PROJECT_ID };
    if (fileHash.length !== 32) return { ok: false, value: ERR_INVALID_HASH };
    if (!note || note.length > 200) return { ok: false, value: ERR_INVALID_NOTE };
    if (!["code", "research", "design", "docs", "testing"].includes(category)) return { ok: false, value: ERR_INVALID_CATEGORY };
    if (metadata.length > 500) return { ok: false, value: ERR_INVALID_METADATA };
    const projContribs = this.state.projectContribs.get(projectId) || [];
    if (projContribs.length >= this.state.maxContribsPerProject) return { ok: false, value: ERR_MAX_CONTRIBS_EXCEEDED };
    const key = `${projectId}-${this.state.nextContribId}`;
    if (this.state.contributions.has(key)) return { ok: false, value: ERR_ALREADY_LOGGED };
    if (!this.state.authorityContract) return { ok: false, value: ERR_NOT_AUTHORIZED };

    this.stxTransfers.push({ amount: this.state.contribFee, from: this.caller, to: this.state.authorityContract });

    const contrib: Contrib = {
      hash: fileHash,
      note,
      category,
      timestamp: this.blockHeight,
      contributor: this.caller,
      verified: false,
      verifCount: 0,
      status: true,
      metadata,
    };
    this.state.contributions.set(key, contrib);
    this.state.projectContribs.set(projectId, [...projContribs, this.state.nextContribId]);
    const contribsByContrib = this.state.contribsByContributor.get(this.caller) || [];
    this.state.contribsByContributor.set(this.caller, [...contribsByContrib, { projectId, contribId: this.state.nextContribId }]);
    const id = this.state.nextContribId;
    this.state.nextContribId++;
    return { ok: true, value: id };
  }

  verifyContrib(projectId: number, contribId: number): Result<boolean> {
    const key = `${projectId}-${contribId}`;
    const contrib = this.state.contributions.get(key);
    if (!contrib) return { ok: false, value: ERR_CONTRIB_NOT_FOUND };
    if (!this.teamMembers.get(projectId)?.has(this.caller)) return { ok: false, value: ERR_INVALID_VERIFIER };
    if (contrib.contributor === this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    const verifiers = this.state.contribVerifiers.get(key) || [];
    if (verifiers.includes(this.caller)) return { ok: false, value: ERR_ALREADY_LOGGED };
    if (!contrib.status) return { ok: false, value: ERR_VERIFICATION_FAILED };
    const newVerifiers = [...verifiers, this.caller];
    if (newVerifiers.length > 50) return { ok: false, value: false };
    this.state.contribVerifiers.set(key, newVerifiers);
    const newCount = contrib.verifCount + 1;
    const updated: Contrib = { ...contrib, verifCount: newCount, verified: newCount >= this.state.verifThreshold };
    this.state.contributions.set(key, updated);
    return { ok: true, value: true };
  }

  lockContrib(projectId: number, contribId: number): Result<boolean> {
    const key = `${projectId}-${contribId}`;
    const contrib = this.state.contributions.get(key);
    if (!contrib) return { ok: false, value: ERR_CONTRIB_NOT_FOUND };
    if (contrib.contributor !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!contrib.verified) return { ok: false, value: ERR_VERIFICATION_FAILED };
    const updated: Contrib = { ...contrib, status: false };
    this.state.contributions.set(key, updated);
    return { ok: true, value: true };
  }

  getContrib(projectId: number, contribId: number): Contrib | null {
    return this.state.contributions.get(`${projectId}-${contribId}`) || null;
  }

  getTotalContribs(projectId: number): Result<number> {
    const projContribs = this.state.projectContribs.get(projectId) || [];
    return { ok: true, value: projContribs.length };
  }

  getContribCount(): Result<number> {
    return { ok: true, value: this.state.nextContribId };
  }
}

describe("ContribLogger", () => {
  let contract: ContribLoggerMock;

  beforeEach(() => {
    contract = new ContribLoggerMock();
    contract.reset();
    contract.projects.add(1);
    contract.teamMembers.set(1, new Set(["ST1TEST", "ST2TEST"]));
  });

  it("submits a contribution successfully", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    const result = contract.submitContrib(1, hash, "Initial commit", "code", "metadata here");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const contrib = contract.getContrib(1, 0);
    expect(contrib?.note).toBe("Initial commit");
    expect(contrib?.category).toBe("code");
    expect(contrib?.contributor).toBe("ST1TEST");
    expect(contract.stxTransfers).toEqual([{ amount: 10, from: "ST1TEST", to: "STAUTH" }]);
  });

  it("rejects submission without authority", () => {
    const hash = new Uint8Array(32).fill(0);
    const result = contract.submitContrib(1, hash, "Commit", "code", "meta");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid hash", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(31).fill(0);
    const result = contract.submitContrib(1, hash, "Commit", "code", "meta");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("rejects non-team member submission", () => {
    contract.setAuthorityContract("STAUTH");
    contract.caller = "ST3FAKE";
    const hash = new Uint8Array(32).fill(0);
    const result = contract.submitContrib(1, hash, "Commit", "code", "meta");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_TEAM_MEMBER);
  });

  it("verifies a contribution successfully", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    contract.caller = "ST2TEST";
    const result = contract.verifyContrib(1, 0);
    expect(result.ok).toBe(true);
    const contrib = contract.getContrib(1, 0);
    expect(contrib?.verifCount).toBe(1);
    expect(contrib?.verified).toBe(false);
  });

  it("rejects verification by contributor", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    const result = contract.verifyContrib(1, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("reaches verified status after threshold", () => {
    contract.setAuthorityContract("STAUTH");
    contract.setVerifThreshold(1);
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    contract.caller = "ST2TEST";
    contract.verifyContrib(1, 0);
    const contrib = contract.getContrib(1, 0);
    expect(contrib?.verified).toBe(true);
  });

  it("locks a verified contribution", () => {
    contract.setAuthorityContract("STAUTH");
    contract.setVerifThreshold(1);
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    contract.caller = "ST2TEST";
    contract.verifyContrib(1, 0);
    contract.caller = "ST1TEST";
    const result = contract.lockContrib(1, 0);
    expect(result.ok).toBe(true);
    const contrib = contract.getContrib(1, 0);
    expect(contrib?.status).toBe(false);
  });

  it("rejects lock without verification", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    const result = contract.lockContrib(1, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VERIFICATION_FAILED);
  });

  it("returns total contributions for project", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit1", "code", "meta");
    contract.submitContrib(1, hash, "Commit2", "research", "meta");
    const result = contract.getTotalContribs(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("rejects submission for non-existent project", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    const result = contract.submitContrib(999, hash, "Commit", "code", "meta");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PROJECT_NOT_FOUND);
  });

  it("rejects duplicate verification", () => {
    contract.setAuthorityContract("STAUTH");
    const hash = new Uint8Array(32).fill(0);
    contract.submitContrib(1, hash, "Commit", "code", "meta");
    contract.caller = "ST2TEST";
    contract.verifyContrib(1, 0);
    const result = contract.verifyContrib(1, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_LOGGED);
  });

  it("sets contrib fee successfully", () => {
    contract.setAuthorityContract("STAUTH");
    const result = contract.setContribFee(20);
    expect(result.ok).toBe(true);
    expect(contract.state.contribFee).toBe(20);
  });
});