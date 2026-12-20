// supabaseのモック
const mockLimit = jest.fn().mockResolvedValue({ data: [], error: null });
const mockSingle = jest.fn().mockResolvedValue({ data: {}, error: null });
const mockMaybeSingle = jest.fn().mockResolvedValue({ data: null, error: null });
const mockIs = jest.fn();
const mockOrder = jest
  .fn()
  .mockReturnValue({ limit: mockLimit, data: [], error: null });
const mockEqChain = {
  eq: jest.fn(),
  is: mockIs,
  order: mockOrder,
  single: mockSingle,
  maybeSingle: mockMaybeSingle,
  then: jest.fn(),
};
mockEqChain.eq.mockReturnValue(mockEqChain);
mockIs.mockReturnValue(mockEqChain);
mockEqChain.then.mockImplementation((onFulfilled) => {
  return Promise.resolve({ data: [], error: null }).then(onFulfilled);
});

const mockEq = jest.fn().mockReturnValue(mockEqChain);
const mockSelect = jest.fn().mockReturnValue(mockEqChain);
const mockUpdate = jest.fn().mockReturnValue({ eq: mockEq });
const mockInsert = jest.fn().mockResolvedValue({ data: {}, error: null });
const mockDelete = jest.fn().mockResolvedValue({ data: {}, error: null });
const mockOr = jest.fn().mockReturnValue({ order: mockOrder });
const mockFrom = jest.fn().mockReturnValue({
  select: mockSelect,
  update: mockUpdate,
  insert: mockInsert,
  delete: mockDelete,
  eq: mockEq,
  or: mockOr,
  order: mockOrder,
});

const mockRpc = jest.fn().mockResolvedValue({ data: [], error: null });

const mockGetSession = jest.fn().mockResolvedValue({
  data: { session: { user: { id: "test-user-id" } } },
  error: null,
});

const mockSignInWithPassword = jest
  .fn()
  .mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });

const mockSignUp = jest
  .fn()
  .mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });

const mockSignInWithIdToken = jest
  .fn()
  .mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });

const mockSignOut = jest.fn().mockResolvedValue({ error: null });

export const supabase = {
  from: mockFrom,
  rpc: mockRpc,
  auth: {
    getSession: mockGetSession,
    signInWithPassword: mockSignInWithPassword,
    signUp: mockSignUp,
    signInWithIdToken: mockSignInWithIdToken,
    signOut: mockSignOut,
  },
};

// モック関数をエクスポートして、テストで使用できるようにする
export const mockFunctions = {
  mockFrom,
  mockSelect,
  mockEq: mockEqChain.eq,
  mockThen: mockEqChain.then,
  mockSingle,
  mockMaybeSingle,
  mockIs,
  mockUpdate,
  mockInsert,
  mockDelete,
  mockOrder,
  mockOr,
  mockGetSession,
  mockSignInWithPassword,
  mockSignUp,
  mockSignInWithIdToken,
  mockSignOut,
  mockRpc,
  mockLimit,
  mockMatch: jest.fn().mockResolvedValue({ data: null, error: null }),
  mockIlike: jest.fn().mockReturnValue({ order: mockOrder }),
};

// モックのリセット関数
export const resetMocks = () => {
  Object.values(mockFunctions).forEach((mock) => {
    if (typeof mock.mockReset === "function") {
      mock.mockReset();
    }
  });
};
