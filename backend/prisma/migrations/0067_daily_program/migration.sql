-- The day's program of a class: the activity library (Kiddoo's and each school's), the day templates, each class's program per day.
-- CreateEnum
CREATE TYPE "ActivityCategory" AS ENUM ('motor', 'language', 'art', 'music', 'sensory', 'autonomy', 'discovery', 'free_play');

-- CreateEnum
CREATE TYPE "ActivityPlace" AS ENUM ('indoor', 'outdoor', 'any');

-- CreateEnum
CREATE TYPE "ActivityPace" AS ENUM ('calm', 'active');

-- CreateEnum
CREATE TYPE "ProgramSlotKind" AS ENUM ('routine', 'activity');

-- CreateEnum
CREATE TYPE "ProgramSlotNeed" AS ENUM ('any', 'calm', 'active', 'outdoor');

-- CreateEnum
CREATE TYPE "DailyProgramStatus" AS ENUM ('draft', 'validated');

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "show_program_to_parents" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "activities" (
    "id" TEXT NOT NULL,
    "school_id" TEXT,
    "key" TEXT,
    "name_fr" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "description_fr" TEXT,
    "description_ar" TEXT,
    "goal_fr" TEXT,
    "goal_ar" TEXT,
    "materials_fr" TEXT,
    "materials_ar" TEXT,
    "category" "ActivityCategory" NOT NULL,
    "age_min_months" INTEGER NOT NULL,
    "age_max_months" INTEGER NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "place" "ActivityPlace" NOT NULL DEFAULT 'indoor',
    "pace" "ActivityPace" NOT NULL DEFAULT 'calm',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_hidden_activities" (
    "school_id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_hidden_activities_pkey" PRIMARY KEY ("school_id","activity_id")
);

-- CreateTable
CREATE TABLE "day_templates" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "classroom_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "day_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "day_template_slots" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "start" TEXT NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "kind" "ProgramSlotKind" NOT NULL,
    "routine" TEXT,
    "label_fr" TEXT,
    "label_ar" TEXT,
    "need" "ProgramSlotNeed" NOT NULL DEFAULT 'any',

    CONSTRAINT "day_template_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_programs" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "classroom_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "DailyProgramStatus" NOT NULL DEFAULT 'draft',
    "validated_at" TIMESTAMP(3),
    "validated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_program_items" (
    "id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "start" TEXT NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "kind" "ProgramSlotKind" NOT NULL,
    "routine" TEXT,
    "label_fr" TEXT,
    "label_ar" TEXT,
    "need" "ProgramSlotNeed" NOT NULL DEFAULT 'any',
    "activity_id" TEXT,
    "note" TEXT,
    "done_at" TIMESTAMP(3),

    CONSTRAINT "daily_program_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "activities_key_key" ON "activities"("key");

-- CreateIndex
CREATE INDEX "activities_school_id_deleted_at_idx" ON "activities"("school_id", "deleted_at");

-- CreateIndex
CREATE INDEX "day_templates_school_id_classroom_id_idx" ON "day_templates"("school_id", "classroom_id");

-- CreateIndex
CREATE INDEX "day_template_slots_template_id_position_idx" ON "day_template_slots"("template_id", "position");

-- CreateIndex
CREATE INDEX "daily_programs_school_id_date_idx" ON "daily_programs"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_programs_classroom_id_date_key" ON "daily_programs"("classroom_id", "date");

-- CreateIndex
CREATE INDEX "daily_program_items_program_id_position_idx" ON "daily_program_items"("program_id", "position");

-- CreateIndex
CREATE INDEX "daily_program_items_activity_id_idx" ON "daily_program_items"("activity_id");

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_hidden_activities" ADD CONSTRAINT "school_hidden_activities_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_hidden_activities" ADD CONSTRAINT "school_hidden_activities_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "day_templates" ADD CONSTRAINT "day_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "day_templates" ADD CONSTRAINT "day_templates_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "day_template_slots" ADD CONSTRAINT "day_template_slots_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "day_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_programs" ADD CONSTRAINT "daily_programs_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_programs" ADD CONSTRAINT "daily_programs_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_program_items" ADD CONSTRAINT "daily_program_items_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "daily_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_program_items" ADD CONSTRAINT "daily_program_items_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

