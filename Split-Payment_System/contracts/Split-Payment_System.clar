;; Split Payment System Smart Contract
;; Allows users to create payment splits and distribute funds automatically

;; Define constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-invalid-split (err u101))
(define-constant err-insufficient-funds (err u102))
(define-constant err-split-not-found (err u103))
(define-constant err-unauthorized (err u104))
(define-constant err-invalid-percentage (err u105))
(define-constant err-already-exists (err u106))

;; Define data variables
(define-data-var next-split-id uint u1)

;; Define data maps
(define-map payment-splits 
  { split-id: uint }
  {
    creator: principal,
    recipients: (list 10 principal),
    percentages: (list 10 uint),
    total-received: uint,
    is-active: bool,
    name: (string-ascii 50)
  }
)

(define-map user-splits 
  { user: principal }
  { split-ids: (list 20 uint) }
)

;; Helper function to validate percentages sum to 100
(define-private (sum-percentages (percentages (list 10 uint)))
  (fold + percentages u0)
)

;; Helper function to validate recipients and percentages lists have same length
(define-private (validate-lists-length (recipients (list 10 principal)) (percentages (list 10 uint)))
  (is-eq (len recipients) (len percentages))
)

;; Create a new payment split
(define-public (create-split 
  (name (string-ascii 50))
  (recipients (list 10 principal))
  (percentages (list 10 uint))
)
  (let (
    (split-id (var-get next-split-id))
    (current-user-splits (default-to { split-ids: (list) } (map-get? user-splits { user: tx-sender })))
  )
    ;; Validate inputs
    (asserts! (validate-lists-length recipients percentages) err-invalid-split)
    (asserts! (is-eq (sum-percentages percentages) u100) err-invalid-percentage)
    (asserts! (> (len recipients) u0) err-invalid-split)
    
    ;; Create the split
    (map-set payment-splits 
      { split-id: split-id }
      {
        creator: tx-sender,
        recipients: recipients,
        percentages: percentages,
        total-received: u0,
        is-active: true,
        name: name
      }
    )
    
    ;; Update user's split list
    (map-set user-splits 
      { user: tx-sender }
      { split-ids: (unwrap! (as-max-len? (append (get split-ids current-user-splits) split-id) u20) err-invalid-split) }
    )
    
    ;; Increment next split ID
    (var-set next-split-id (+ split-id u1))
    
    (ok split-id)
  )
)

;; Calculate individual share
(define-private (calculate-share (percentage uint) (total uint))
  (/ (* total percentage) u100)
)

;; Private function to transfer to a single recipient
(define-private (transfer-to-recipient (recipient principal) (amount uint))
  (as-contract (stx-transfer? amount tx-sender recipient))
)

;; Send payment to a split
(define-public (send-to-split (split-id uint) (amount uint))
  (let (
    (split-data (unwrap! (map-get? payment-splits { split-id: split-id }) err-split-not-found))
    (recipients (get recipients split-data))
    (percentages (get percentages split-data))
  )
    ;; Validate split is active
    (asserts! (get is-active split-data) err-split-not-found)
    (asserts! (> amount u0) err-insufficient-funds)
    
    ;; Transfer funds from sender to contract
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    
    ;; Distribute funds directly using fold
    (let (
      (distribution-result (fold distribute-single-payment 
        (zip recipients percentages)
        { amount: amount, success: true }
      ))
    )
      ;; Check if distribution was successful
      (asserts! (get success distribution-result) err-insufficient-funds)
    )
    
    ;; Update total received
    (map-set payment-splits 
      { split-id: split-id }
      (merge split-data { total-received: (+ (get total-received split-data) amount) })
    )
    
    (ok true)
  )
)

;; Helper function for fold operation to distribute payments
(define-private (distribute-single-payment 
  (recipient-data { recipient: principal, percentage: uint })
  (acc { amount: uint, success: bool })
)
  (if (get success acc)
    (let (
      (share (calculate-share (get percentage recipient-data) (get amount acc)))
    )
      (match (transfer-to-recipient (get recipient recipient-data) share)
        success-val { amount: (get amount acc), success: true }
        error-val { amount: (get amount acc), success: false }
      )
    )
    acc
  )
)

;; Helper function to zip two lists together
(define-private (zip 
  (recipients (list 10 principal))
  (percentages (list 10 uint))
)
  (map create-recipient-data recipients percentages)
)

;; Helper function to create recipient data tuple
(define-private (create-recipient-data (recipient principal) (percentage uint))
  { recipient: recipient, percentage: percentage }
)

;; Deactivate a split (only creator can do this)
(define-public (deactivate-split (split-id uint))
  (let (
    (split-data (unwrap! (map-get? payment-splits { split-id: split-id }) err-split-not-found))
  )
    ;; Only creator can deactivate
    (asserts! (is-eq tx-sender (get creator split-data)) err-unauthorized)
    
    ;; Update split status
    (map-set payment-splits 
      { split-id: split-id }
      (merge split-data { is-active: false })
    )
    
    (ok true)
  )
)

;; Reactivate a split (only creator can do this)
(define-public (reactivate-split (split-id uint))
  (let (
    (split-data (unwrap! (map-get? payment-splits { split-id: split-id }) err-split-not-found))
  )
    ;; Only creator can reactivate
    (asserts! (is-eq tx-sender (get creator split-data)) err-unauthorized)
    
    ;; Update split status
    (map-set payment-splits 
      { split-id: split-id }
      (merge split-data { is-active: true })
    )
    
    (ok true)
  )
)

;; Read-only functions

;; Get split details
(define-read-only (get-split (split-id uint))
  (map-get? payment-splits { split-id: split-id })
)

;; Get user's splits
(define-read-only (get-user-splits (user principal))
  (map-get? user-splits { user: user })
)

;; Get next split ID
(define-read-only (get-next-split-id)
  (var-get next-split-id)
)

;; Check if split is active
(define-read-only (is-split-active (split-id uint))
  (match (map-get? payment-splits { split-id: split-id })
    split-data (get is-active split-data)
    false
  )
)

;; Get split total received
(define-read-only (get-split-total (split-id uint))
  (match (map-get? payment-splits { split-id: split-id })
    split-data (get total-received split-data)
    u0
  )
)