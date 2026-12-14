import { Module } from "@nestjs/common";
import { ClassificationRulesController } from "../classification-rules/classification-rules.controller.js";
import { ClassificationRulesRepository } from "../classification-rules/classification-rules.repository.js";
import { NotificationReviewsController } from "../notification-transactions/notification-reviews.controller.js";
import { NotificationReviewsRepository } from "../notification-transactions/notification-reviews.repository.js";
import type { Pool } from "pg";
import { MeModule, API_DATABASE_POOL } from "../me/me.module.js";
import { UserDatabase } from "./user-database.js";
import { ProfilesController } from "../profiles/profiles.controller.js";
import { ProfilesRepository } from "../profiles/profiles.repository.js";
import { AccountsController } from "../accounts/accounts.controller.js";
import { AccountsRepository } from "../accounts/accounts.repository.js";
import { CategoriesController } from "../categories/categories.controller.js";
import { CategoriesRepository } from "../categories/categories.repository.js";
import { TransactionsController } from "../transactions/transactions.controller.js";
import { TransactionsRepository } from "../transactions/transactions.repository.js";
import { CollectorController } from "../collector/collector.controller.js";
import { CollectorRepository } from "../collector/collector.repository.js";
import { NotificationConsentRepository } from "../collector/notification-consent.repository.js";
import { NotificationConsentController } from "../collector/notification-consent.controller.js";
import { NotificationTransactionsController } from "../notification-transactions/notification-transactions.controller.js";
import { NotificationTransactionsRepository } from "../notification-transactions/notification-transactions.repository.js";
import { syntheticNotificationRepository } from "../notification-transactions/synthetic-policy.js";
import { SourceMappingsRepository } from "../source-mappings/source-mappings.repository.js";
import { SourceMappingsController } from "../source-mappings/source-mappings.controller.js";
import { LedgerRelationsController } from "../ledger-relations/ledger-relations.controller.js";
import { LedgerRelationsRepository } from "../ledger-relations/ledger-relations.repository.js";
import { OpeningBaselinesController } from "../accounts/opening-baselines.controller.js";
import { OpeningBaselinesRepository } from "../accounts/opening-baselines.repository.js";
import { LedgerSummaryController } from "../transactions/ledger-summary.controller.js";
import { LedgerSummaryRepository } from "../transactions/ledger-summary.repository.js";

/** 기존 인증 풀/가드를 재사용해 세 기능을 연결한다. 새 풀·고권한 계정·우회 인증은 만들지 않는다. */
@Module({
  imports: [MeModule],
  controllers: [
    LedgerRelationsController,
    OpeningBaselinesController,
    LedgerSummaryController,
    ClassificationRulesController,
    ProfilesController,
    AccountsController,
    CategoriesController,
    TransactionsController,
    CollectorController,
    NotificationConsentController,
    NotificationTransactionsController,
    SourceMappingsController,
    NotificationReviewsController,
  ],
  providers: [
    {provide: LedgerRelationsRepository,inject:[UserDatabase],useFactory:(db:UserDatabase)=>new LedgerRelationsRepository(db)},
    {provide: OpeningBaselinesRepository,inject:[UserDatabase],useFactory:(db:UserDatabase)=>new OpeningBaselinesRepository(db)},
    {provide: LedgerSummaryRepository,inject:[UserDatabase],useFactory:(db:UserDatabase)=>new LedgerSummaryRepository(db)},
    {
      provide: ClassificationRulesRepository,
      inject: [UserDatabase],
      useFactory: (db: UserDatabase) => new ClassificationRulesRepository(db),
    },
    {
      provide: NotificationReviewsRepository,
      inject: [UserDatabase],
      useFactory: (db: UserDatabase) => new NotificationReviewsRepository(db),
    },
    {
      provide: SourceMappingsRepository,
      inject: [UserDatabase],
      useFactory: (db: UserDatabase) => new SourceMappingsRepository(db),
    },
    {
      provide: NotificationTransactionsRepository,
      inject: [UserDatabase],
      /** @param db 사용자 DB 경계. 기본 비활성이며 개발 모드의 지정 시험 계정만 합성 자료를 저장한다. */
      useFactory: (db: UserDatabase) =>
        syntheticNotificationRepository(db, process.env),
    },
    {
      provide: NotificationConsentRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 서버 동의 저장소. */
      useFactory: (db: UserDatabase) => new NotificationConsentRepository(db),
    },
    {
      provide: CollectorRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 수집 설정 저장소. */
      useFactory: (db: UserDatabase) => new CollectorRepository(db),
    },
    {
      provide: TransactionsRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 거래 저장소. */
      useFactory: (db: UserDatabase) => new TransactionsRepository(db),
    },
    {
      provide: UserDatabase,
      inject: [API_DATABASE_POOL],
      /** @param pool 프로세스 소유 공유 풀. @returns 요청별 transaction 실행기. */
      useFactory: (pool: Pool) => new UserDatabase(pool),
    },
    {
      provide: ProfilesRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 프로필 저장소. */
      useFactory: (db: UserDatabase) => new ProfilesRepository(db),
    },
    {
      provide: AccountsRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 계좌 저장소. */
      useFactory: (db: UserDatabase) => new AccountsRepository(db),
    },
    {
      provide: CategoriesRepository,
      inject: [UserDatabase],
      /** @param db 사용자 transaction 경계. @returns 분류 저장소. */
      useFactory: (db: UserDatabase) => new CategoriesRepository(db),
    },
  ],
})
export class CoreModule {}
