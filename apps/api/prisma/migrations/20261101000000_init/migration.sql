-- CreateEnum
CREATE TYPE "estado_autorizacion" AS ENUM ('AUTORIZADA', 'EN_AUDITORIA', 'ANULADA');

-- CreateTable
CREATE TABLE "afiliados" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "documento" VARCHAR(10) NOT NULL,
    "inicio_poliza" DATE NOT NULL,
    "antiguedad_reconocida" DATE NOT NULL,
    "preexistencias_cie10" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "copagos_externos_anio_actual" BIGINT NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "afiliados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "autorizaciones" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "afiliado_id" UUID NOT NULL,
    "servicio" VARCHAR(6) NOT NULL,
    "ips" VARCHAR(10) NOT NULL,
    "estado" "estado_autorizacion" NOT NULL,
    "copago" BIGINT NOT NULL,
    "diagnostico" VARCHAR(7) NOT NULL,
    "motivo_revision" VARCHAR(20),
    "usuario_registro" VARCHAR(50) NOT NULL,
    "fecha_hora" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "autorizaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "afiliados_documento_key" ON "afiliados"("documento");

-- CreateIndex
CREATE INDEX "autorizaciones_ips_fecha_hora_idx" ON "autorizaciones"("ips", "fecha_hora");

-- CreateIndex
CREATE INDEX "autorizaciones_afiliado_fecha_hora_estado_idx" ON "autorizaciones"("afiliado_id", "fecha_hora", "estado");

-- AddForeignKey
ALTER TABLE "autorizaciones" ADD CONSTRAINT "autorizaciones_afiliado_id_fkey" FOREIGN KEY ("afiliado_id") REFERENCES "afiliados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
