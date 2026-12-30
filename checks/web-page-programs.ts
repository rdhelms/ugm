// Reruns the web platform tests of two things that a page gives a program, on machines/web-page, as checks/web-platform-tests.ts says:
//   web-page-webassembly  WebAssembly programs that a page compiles, starts, gives its own functions, and calls (wasm/jsapi)
//   web-page-databases    databases that a page keeps (IndexedDB)
// Of both, the tests that are a program each (x.any.js) are run. Left out are those of what is proposed for a standard, of what version 3 of
// WebAssembly adds and of memories whose buffers change their size, those that compare the names of everything with a standard's text
// (idlharness), and two that write more than a page may keep here (interleaved-cursors).

import { programPage, webPlatformCheck } from './web-platform-tests.ts';

const programs = (directory: string, names: string) => names.trim().split(/\s+/).map((n) => programPage(`${directory}/${n}.any.js`));

export const webPageWebassembly = webPlatformCheck('web-page-webassembly', 2, programs('wasm/jsapi', `
  constructor/compile constructor/instantiate-bad-imports constructor/instantiate constructor/multi-value constructor/toStringTag
  constructor/validate global/constructor global/toString global/value-get-set global/valueOf instance/constructor-bad-imports
  instance/constructor-caching instance/constructor instance/exports instance/toString interface memory/buffer memory/constructor memory/grow
  memory/toString module/constructor module/customSections module/exports module/imports module/toString prototypes table/constructor table/get-set
  table/grow table/length table/toString
`), 20_000);

export const webPageDatabases = webPlatformCheck('web-page-databases', 4, programs('IndexedDB', `
  abort-in-initial-upgradeneeded bindings-inject-keys-bypass bindings-inject-values-bypass blob-composite-blob-reads blob-contenttype
  blob-delete-objectstore-db blob-slice-put blob-valid-after-abort blob-valid-after-deletion blob-valid-before-commit clone-before-keypath-eval
  close-in-upgradeneeded crashtests/create-index cursor-overloads delete-range delete-request-queue error-attributes event-dispatch-active-flag
  fire-error-event-exception fire-success-event-exception fire-upgradeneeded-event-exception get-databases globalscope-indexedDB-SameObject
  historical idb-binary-key-detached idb-binary-key-roundtrip idb-explicit-commit-throw idb-explicit-commit idb_binary_key_conversion
  idbcursor-advance-continue-async idbcursor-advance-exception-order idbcursor-advance-invalid idbcursor-advance idbcursor-continue-exception-order
  idbcursor-continue idbcursor-continuePrimaryKey-exception-order idbcursor-continuePrimaryKey-exceptions idbcursor-continuePrimaryKey
  idbcursor-delete-exception-order idbcursor-direction-index-keyrange idbcursor-direction-index idbcursor-direction-objectstore-keyrange
  idbcursor-direction-objectstore idbcursor-direction idbcursor-iterating-update idbcursor-key idbcursor-primarykey idbcursor-request-source
  idbcursor-request idbcursor-reused idbcursor-source idbcursor-update-exception-order idbcursor_advance_index idbcursor_advance_objectstore
  idbcursor_continue_delete_objectstore idbcursor_continue_index idbcursor_continue_invalid idbcursor_continue_objectstore idbcursor_delete_index
  idbcursor_delete_objectstore idbcursor_iterating idbcursor_update_index idbcursor_update_objectstore idbdatabase-createObjectStore-exception-order
  idbdatabase-deleteObjectStore-exception-order idbdatabase-transaction-exception-order idbdatabase_close idbdatabase_createObjectStore
  idbdatabase_deleteObjectStore idbdatabase_transaction idbfactory-deleteDatabase-request-success idbfactory-open-error-properties
  idbfactory-open-request-error idbfactory-open-request-success idbfactory_cmp idbfactory_deleteDatabase idbfactory_open idbindex-getAll-enforcerange
  idbindex-getAllKeys-enforcerange idbindex-multientry idbindex-objectStore-SameObject idbindex-query-exception-order idbindex-rename-abort
  idbindex-rename-errors idbindex-rename idbindex-request-source idbindex_count idbindex_get idbindex_getAll-options idbindex_getAll
  idbindex_getAllKeys-options idbindex_getAllKeys idbindex_getAllRecords idbindex_getKey idbindex_indexNames idbindex_keyPath idbindex_openCursor
  idbindex_openKeyCursor idbindex_reverse_cursor idbindex_tombstones idbkeyrange-includes idbkeyrange idbkeyrange_incorrect
  idbobjectstore-add-put-exception-order idbobjectstore-clear-exception-order idbobjectstore-delete-exception-order
  idbobjectstore-deleteIndex-exception-order idbobjectstore-getAll-enforcerange idbobjectstore-getAllKeys-enforcerange idbobjectstore-index-finished
  idbobjectstore-put-unique-index-constraint-is-atomic idbobjectstore-query-exception-order idbobjectstore-rename-abort idbobjectstore-rename-errors
  idbobjectstore-rename-store idbobjectstore-request-source idbobjectstore-transaction-SameObject idbobjectstore_add idbobjectstore_clear
  idbobjectstore_count idbobjectstore_createIndex idbobjectstore_delete idbobjectstore_deleteIndex idbobjectstore_get idbobjectstore_getAll-options
  idbobjectstore_getAll idbobjectstore_getAllKeys-options idbobjectstore_getAllKeys idbobjectstore_getAllRecords idbobjectstore_getKey
  idbobjectstore_index idbobjectstore_keyPath idbobjectstore_openCursor idbobjectstore_openCursor_invalid idbobjectstore_openKeyCursor
  idbobjectstore_put idbrequest-onupgradeneeded idbrequest_error idbrequest_result idbtransaction-db-SameObject
  idbtransaction-objectStore-exception-order idbtransaction-objectStore-finished idbtransaction-oncomplete idbtransaction idbtransaction_abort
  idbtransaction_objectStoreNames idbversionchangeevent index_sort_order key-conversion-exceptions key_invalid key_valid keygenerator keyorder
  keypath-exceptions keypath-special-identifiers keypath keypath_invalid keypath_maxsize large-requests-abort list_ordering name-scopes
  nested-cloning-basic nested-cloning-large-multiple nested-cloning-large nested-cloning-small objectstore_keyorder open-request-queue
  parallel-cursors-upgrade reading-autoincrement-indexes-cursors reading-autoincrement-indexes reading-autoincrement-store-cursors
  reading-autoincrement-store request-abort-ordering request-event-ordering-large-mixed-with-small-values
  request-event-ordering-large-then-small-values request-event-ordering-large-values request-event-ordering-reads request-event-ordering-small-values
  request_bubble-and-capture string-list-ordering structured-clone-transaction-state structured-clone transaction-abort-generator-revert
  transaction-abort-index-metadata-revert transaction-abort-multiple-metadata-revert transaction-abort-object-store-metadata-revert
  transaction-abort-request-error transaction-create_in_versionchange transaction-deactivation-timing transaction-lifetime-empty transaction-lifetime
  transaction-relaxed-durability transaction-requestqueue transaction-scheduling-across-connections transaction-scheduling-across-databases
  transaction-scheduling-mixed-scopes transaction-scheduling-ordering transaction-scheduling-ro-waits-for-rw transaction-scheduling-rw-scopes
  transaction-scheduling-within-database transaction_bubble-and-capture upgrade-transaction-deactivation-timing
  upgrade-transaction-lifecycle-backend-aborted upgrade-transaction-lifecycle-committed upgrade-transaction-lifecycle-user-aborted value
  value_recursive writer-starvation
`), 60_000);
