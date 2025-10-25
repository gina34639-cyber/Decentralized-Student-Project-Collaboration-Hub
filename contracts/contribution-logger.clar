(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PROJECT-ID u101)
(define-constant ERR-INVALID-HASH u102)
(define-constant ERR-INVALID-NOTE u103)
(define-constant ERR-INVALID-CATEGORY u104)
(define-constant ERR-INVALID-TIMESTAMP u105)
(define-constant ERR-NOT-TEAM-MEMBER u106)
(define-constant ERR-ALREADY-LOGGED u107)
(define-constant ERR-CONTRIB-NOT-FOUND u108)
(define-constant ERR-VERIFICATION-FAILED u109)
(define-constant ERR-INVALID-VERIFIER u110)
(define-constant ERR-MAX-CONTRIBS-EXCEEDED u111)
(define-constant ERR-INVALID-STATUS u112)
(define-constant ERR-INVALID-METADATA u113)
(define-constant ERR-INVALID-UPDATE-PARAM u114)
(define-constant ERR-MAX-VERIFIERS-EXCEEDED u115)
(define-constant ERR-INVALID-VERIF-THRESHOLD u116)
(define-constant ERR-PROJECT-NOT-FOUND u117)
(define-constant ERR-CONTRIB-LOCKED u118)
(define-constant ERR-INVALID-QUERY-PARAM u119)
(define-constant ERR-INVALID-OWNER u120)

(define-data-var next-contrib-id uint u0)
(define-data-var max-contribs-per-project uint u1000)
(define-data-var verif-threshold uint u3)
(define-data-var authority-contract (optional principal) none)
(define-data-var contrib-fee uint u10)

(define-map contributions
  { project-id: uint, contrib-id: uint }
  {
    hash: (buff 32),
    note: (string-ascii 200),
    category: (string-ascii 20),
    timestamp: uint,
    contributor: principal,
    verified: bool,
    verif-count: uint,
    status: bool,
    metadata: (string-utf8 500)
  }
)

(define-map project-contribs
  { project-id: uint }
  (list 1000 uint)
)

(define-map contrib-verifiers
  { project-id: uint, contrib-id: uint }
  (list 50 principal)
)

(define-map contribs-by-contributor
  { contributor: principal }
  (list 1000 { project-id: uint, contrib-id: uint })
)

(define-read-only (get-contrib (project-id uint) (contrib-id uint))
  (map-get? contributions { project-id: project-id, contrib-id: contrib-id })
)

(define-read-only (get-project-contribs (project-id uint))
  (map-get? project-contribs { project-id: project-id })
)

(define-read-only (get-contrib-verifiers (project-id uint) (contrib-id uint))
  (map-get? contrib-verifiers { project-id: project-id, contrib-id: contrib-id })
)

(define-read-only (get-contribs-by-contributor (contributor principal))
  (map-get? contribs-by-contributor { contributor: contributor })
)

(define-read-only (is-contrib-registered (project-id uint) (contrib-id uint))
  (is-some (map-get? contributions { project-id: project-id, contrib-id: contrib-id }))
)

(define-private (validate-project-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR-INVALID-PROJECT-ID))
)

(define-private (validate-hash (h (buff 32)))
  (if (is-eq (len h) u32)
      (ok true)
      (err ERR-INVALID-HASH))
)

(define-private (validate-note (n (string-ascii 200)))
  (if (and (> (len n) u0) (<= (len n) u200))
      (ok true)
      (err ERR-INVALID-NOTE))
)

(define-private (validate-category (c (string-ascii 20)))
  (if (or (is-eq c "code") (is-eq c "research") (is-eq c "design") (is-eq c "docs") (is-eq c "testing"))
      (ok true)
      (err ERR-INVALID-CATEGORY))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-metadata (m (string-utf8 500)))
  (if (<= (len m) u500)
      (ok true)
      (err ERR-INVALID-METADATA))
)

(define-private (validate-verif-threshold (th uint))
  (if (and (> th u0) (<= th u10))
      (ok true)
      (err ERR-INVALID-VERIF-THRESHOLD))
)

(define-private (is-team-member? (project-id uint) (member principal))
  true
)

(define-private (is-project-exists? (project-id uint))
  true
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (is-none (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-contribs-per-project (new-max uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-max u0) (err ERR-INVALID-UPDATE-PARAM))
    (var-set max-contribs-per-project new-max)
    (ok true)
  )
)

(define-public (set-verif-threshold (new-th uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-verif-threshold new-th))
    (var-set verif-threshold new-th)
    (ok true)
  )
)

(define-public (set-contrib-fee (new-fee uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (var-set contrib-fee new-fee)
    (ok true)
  )
)

(define-public (submit-contrib
  (project-id uint)
  (file-hash (buff 32))
  (note (string-ascii 200))
  (category (string-ascii 20))
  (metadata (string-utf8 500))
)
  (let (
        (caller tx-sender)
        (now-block block-height)
        (next-id (var-get next-contrib-id))
        (current-max (var-get max-contribs-per-project))
        (authority (var-get authority-contract))
        (proj-contribs (default-to (list) (get-project-contribs project-id)))
      )
    (asserts! (is-project-exists? project-id) (err ERR-PROJECT-NOT-FOUND))
    (asserts! (is-team-member? project-id caller) (err ERR-NOT-TEAM-MEMBER))
    (try! (validate-project-id project-id))
    (try! (validate-hash file-hash))
    (try! (validate-note note))
    (try! (validate-category category))
    (try! (validate-metadata metadata))
    (asserts! (< (len proj-contribs) current-max) (err ERR-MAX-CONTRIBS-EXCEEDED))
    (asserts! (not (is-contrib-registered project-id next-id)) (err ERR-ALREADY-LOGGED))
    (let ((authority-recipient (unwrap! authority (err ERR-NOT-AUTHORIZED))))
      (try! (stx-transfer? (var-get contrib-fee) tx-sender authority-recipient))
    )
    (map-set contributions { project-id: project-id, contrib-id: next-id }
      {
        hash: file-hash,
        note: note,
        category: category,
        timestamp: now-block,
        contributor: caller,
        verified: false,
        verif-count: u0,
        status: true,
        metadata: metadata
      }
    )
    (map-set project-contribs { project-id: project-id }
      (unwrap-panic (as-max-len? (append proj-contribs next-id) u1000))
    )
    (map-set contribs-by-contributor { contributor: caller }
      (unwrap-panic (as-max-len? (append (default-to (list) (get-contribs-by-contributor caller)) { project-id: project-id, contrib-id: next-id }) u1000))
    )
    (var-set next-contrib-id (+ next-id u1))
    (print { event: "contrib-submitted", project-id: project-id, contrib-id: next-id })
    (ok next-id)
  )
)

(define-public (verify-contrib (project-id uint) (contrib-id uint))
  (let (
        (caller tx-sender)
        (contrib (map-get? contributions { project-id: project-id, contrib-id: contrib-id }))
        (verifiers (default-to (list) (get-contrib-verifiers project-id contrib-id)))
      )
    (match contrib
      c
        (begin
          (asserts! (is-team-member? project-id caller) (err ERR-INVALID-VERIFIER))
          (asserts! (not (is-eq (get contributor c) caller)) (err ERR-NOT-AUTHORIZED))
          (asserts! (not (fold is-verifier verifiers false)) (err ERR-ALREADY-LOGGED))
          (asserts! (get status c) (err ERR-CONTRIB-LOCKED))
          (let (
                (new-verifiers (unwrap-panic (as-max-len? (append verifiers caller) u50)))
                (new-count (+ (get verif-count c) u1))
              )
            (map-set contrib-verifiers { project-id: project-id, contrib-id: contrib-id } new-verifiers)
            (map-set contributions { project-id: project-id, contrib-id: contrib-id }
              (merge c { verif-count: new-count, verified: (>= new-count (var-get verif-threshold)) })
            )
            (print { event: "contrib-verified", project-id: project-id, contrib-id: contrib-id, verifier: caller })
            (ok true)
          )
        )
      (err ERR-CONTRIB-NOT-FOUND)
    )
  )
)

(define-public (lock-contrib (project-id uint) (contrib-id uint))
  (let ((contrib (map-get? contributions { project-id: project-id, contrib-id: contrib-id })))
    (match contrib
      c
        (begin
          (asserts! (is-eq (get contributor c) tx-sender) (err ERR-NOT-AUTHORIZED))
          (asserts! (get verified c) (err ERR-VERIFICATION-FAILED))
          (map-set contributions { project-id: project-id, contrib-id: contrib-id }
            (merge c { status: false })
          )
          (print { event: "contrib-locked", project-id: project-id, contrib-id: contrib-id })
          (ok true)
        )
      (err ERR-CONTRIB-NOT-FOUND)
    )
  )
)

(define-private (is-verifier (verifier principal) (found bool))
  (or found (is-eq verifier tx-sender))
)

(define-read-only (get-total-contribs (project-id uint))
  (ok (len (default-to (list) (get-project-contribs project-id))))
)

(define-read-only (get-contrib-proof (project-id uint) (contrib-id uint))
  (let ((contrib (get-contrib project-id contrib-id)))
    (match contrib
      c (ok c)
      (err ERR-CONTRIB-NOT-FOUND)
    )
  )
)

(define-public (get-contrib-count)
  (ok (var-get next-contrib-id))
)