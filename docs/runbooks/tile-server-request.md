# ขอตั้ง tile server ของแผนที่ใน namespace `team3`

หน้าแผนที่ของระบบโหลดภาพแผนที่พื้นหลัง (tile) จาก server สาธารณะของ OpenStreetMap OpenStreetMap บล็อกผู้ใช้ที่สร้างภาระให้ server นี้ได้โดยไม่แจ้งล่วงหน้า จึงขอตั้ง tile server ของเราเองใน cluster

ทำที่ `gitops-dev-nwl` ก่อน แล้วทำซ้ำที่ `gitops-uat-nwl`

| ข้อ | ต้องทำ |
|---|---|
| 1 | PVC `osm-tiles-data` และ Job `osm-tiles-import` นำเข้าแผนที่ประเทศไทย |
| 2 | Deployment และ Service `osm-tiles` |
| 3 | เพิ่ม path `/tile/` ใน Ingress เดิมของ `psd-bwc-frontend` |

ชื่อ `osm-tiles*` เป็นชื่อใหม่ เปลี่ยนตามมาตรฐานของทีมได้

## ข้อกำหนด

| เรื่อง | ค่า |
|---|---|
| image | `overv/openstreetmap-tile-server:2.3.0` pin ด้วย digest `sha256:671bf8cf97cf65e21f40d2d53b4ae0062a9afcefffd1c7ce8f9b763f2a5d274f` |
| ข้อมูลแผนที่ | `https://download.geofabrik.de/asia/thailand-latest.osm.pbf` ประมาณ 313 MB |
| port | 80 tile อยู่ที่ `/tile/{z}/{x}/{y}.png` |
| user | ต้องรันเป็น root เพราะ script ของ image ใช้ `service` และ `sudo` เปิด PostgreSQL, Apache และ renderd ใน pod เดียว ถ้า namespace บังคับ non-root จะรันไม่ได้ |
| internet | ขั้น import ต้องออกไป `download.geofabrik.de`, `osmdata.openstreetmap.de` และ `naturalearth.s3.amazonaws.com` ได้ ขั้นรันไม่ต้องออก internet |
| shared memory | mount `emptyDir` แบบ `medium: Memory` ขนาด 192Mi ที่ `/dev/shm` ทั้งใน Job และ Deployment ค่าเริ่มต้น 64 MB ทำให้ PostgreSQL error `could not resize shared memory segment` |
| ดิสก์ | PVC 30Gi |
| RAM | import: request 4Gi, limit 6Gi · รัน: request 2Gi, limit 4Gi |

ค่าดิสก์, RAM และเวลา import ยังไม่ได้วัดกับแผนที่ไทยจริง ให้ตั้งตามนี้ก่อน แล้วค่อยปรับตามค่าที่วัดได้

## 1. PVC และ Job นำเข้าแผนที่

Job โหลดแผนที่ไทยและข้อมูลทะเลกับแนวชายฝั่ง แล้วนำเข้า PostgreSQL บน PVC ไฟล์ที่โหลดมาอยู่ในพื้นที่ของ container เมื่อ Job จบก็หายไป บน PVC เหลือแค่ database

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: osm-tiles-data
  namespace: team3
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 30Gi
---
apiVersion: batch/v1
kind: Job
metadata:
  name: osm-tiles-import
  namespace: team3
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: import
          image: overv/openstreetmap-tile-server@sha256:671bf8cf97cf65e21f40d2d53b4ae0062a9afcefffd1c7ce8f9b763f2a5d274f
          args: ["import"]
          env:
            - { name: DOWNLOAD_PBF, value: "https://download.geofabrik.de/asia/thailand-latest.osm.pbf" }
            - { name: THREADS, value: "4" }
          resources: { requests: { memory: 4Gi, cpu: "2" }, limits: { memory: 6Gi } }
          volumeMounts:
            - { name: data, mountPath: /data/database }
            - { name: shm, mountPath: /dev/shm }
      volumes:
        - name: data
          persistentVolumeClaim: { claimName: osm-tiles-data }
        - name: shm
          emptyDir: { medium: Memory, sizeLimit: 192Mi }
```

- PVC ต้องว่างตอนเริ่ม import ถ้า Job ล้มกลางทาง ให้ลบทั้ง Job และ PVC แล้วสร้างใหม่ เพราะ import ซ้ำบน PVC ที่มีข้อมูลค้างอยู่จะล้ม จึงตั้ง `backoffLimit: 0` ไว้
- Job ต้องจบด้วยสถานะ Complete ก่อนจึงจะ apply ข้อ 2 ได้

## 2. Deployment และ Service `osm-tiles`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: osm-tiles
  namespace: team3
spec:
  replicas: 1
  strategy: { type: Recreate }
  selector:
    matchLabels: { app: osm-tiles }
  template:
    metadata:
      labels: { app: osm-tiles }
    spec:
      containers:
        - name: osm-tiles
          image: overv/openstreetmap-tile-server@sha256:671bf8cf97cf65e21f40d2d53b4ae0062a9afcefffd1c7ce8f9b763f2a5d274f
          args: ["run"]
          env:
            - { name: THREADS, value: "4" }
          ports: [{ containerPort: 80 }]
          resources: { requests: { memory: 2Gi, cpu: "1" }, limits: { memory: 4Gi } }
          startupProbe:
            tcpSocket: { port: 80 }
            periodSeconds: 5
            failureThreshold: 36
          readinessProbe:
            tcpSocket: { port: 80 }
            periodSeconds: 15
          volumeMounts:
            - { name: data, mountPath: /data/database }
            - { name: tiles, mountPath: /data/tiles }
            - { name: shm, mountPath: /dev/shm }
      volumes:
        - name: data
          persistentVolumeClaim: { claimName: osm-tiles-data }
        - name: tiles
          emptyDir: { sizeLimit: 10Gi }
        - name: shm
          emptyDir: { medium: Memory, sizeLimit: 192Mi }
---
apiVersion: v1
kind: Service
metadata:
  name: osm-tiles
  namespace: team3
spec:
  type: ClusterIP
  selector: { app: osm-tiles }
  ports: [{ port: 80, targetPort: 80 }]
```

- replicas 1 และ `strategy: Recreate` เพราะ PostgreSQL ใน pod เปิดไฟล์ database บน PVC ได้ทีละ pod เดียว
- `/data/tiles` เป็นที่เก็บ tile ที่วาดแล้ว renderd รันด้วย user `renderer` จึงต้องเขียนที่นี่ได้ `emptyDir` ให้ทุก user เขียนได้อยู่แล้ว ถ้าเปลี่ยนเป็น PVC ต้อง chown ให้ user `renderer` ก่อน
- tile ใน `emptyDir` หายเมื่อ pod restart server จะวาดใหม่เมื่อมีคนเปิดดูบริเวณนั้น การเปิดครั้งแรกของแต่ละบริเวณช้ากว่าปกติไม่กี่วินาที
- Service เปิดแค่ port 80 ห้ามเปิด 5432 เพราะ PostgreSQL ใน pod ใช้เฉพาะ server นี้

## 3. path `/tile/` ใน Ingress ของ `psd-bwc-frontend`

browser ของผู้ใช้โหลด tile เอง จึงต้องเข้าผ่าน host ของเว็บ เพิ่ม path นี้ใน Ingress เดิม ใช้ host และ TLS เดิม ไม่ต้องมี DNS หรือ certificate ใหม่ อย่า route `/` ของ tile server ออกไป เพราะเป็นหน้า demo ของ image

```yaml
spec:
  rules:
    - host: CHANGE_ME   # host เดิมของ psd-bwc-frontend
      http:
        paths:
          - path: /tile/
            pathType: Prefix
            backend:
              service:
                name: osm-tiles
                port: { number: 80 }
```

## ตรวจหลังติดตั้ง

1. `kubectl -n team3 get job osm-tiles-import` ต้องขึ้น `COMPLETIONS 1/1`
2. ใน pod ต้องโหลด tile ได้

   ```bash
   kubectl -n team3 exec deploy/osm-tiles -- wget -q -O /dev/null http://localhost/tile/6/49/29.png && echo ok
   ```

3. เปิด `https://<host ของเว็บ>/tile/6/49/29.png` ใน browser ต้องเห็นภาพแผนที่บริเวณกรุงเทพฯ

## ลำดับ apply

1. apply ข้อ 1 แล้วรอ Job เสร็จ
2. apply ข้อ 2 และ 3 แล้วตรวจตามหัวข้อก่อนหน้า
3. แจ้งทีมพัฒนาเมื่อตรวจผ่าน ทีมพัฒนาจะเปลี่ยนหน้าเว็บให้โหลด tile จาก `/tile/` แล้ว build frontend ใหม่ ก่อนถึงขั้นนี้หน้าเว็บยังใช้ server สาธารณะตามเดิม

## อัปเดตแผนที่

แผนที่ไม่อัปเดตเอง ถนนใหม่จะขึ้นหลัง import รอบใหม่ ทำเมื่อทีมพัฒนาขอ

1. สร้าง PVC ใหม่ เช่น `osm-tiles-data-2`
2. ลบ Job เดิม แล้วรัน Job ข้อ 1 อีกครั้งโดยชี้ไปที่ PVC ใหม่
3. Job เสร็จแล้ว แก้ `claimName` ใน Deployment เป็น PVC ใหม่ แล้ว rollout
4. ตรวจตามหัวข้อ "ตรวจหลังติดตั้ง" แล้วจึงลบ PVC เก่า

## OSRM

OSRM ปรับเส้นทางให้ตรงถนนได้อย่างเดียว ใช้แทน tile server ไม่ได้ และระบบใหม่ไม่เรียก OSRM แล้ว ถ้า Deployment ของ OSRM ยังรันอยู่ scale เป็น 0 ได้เลย ส่วน Deployment, Service, PVC และ Job ของ OSRM ให้ลบเมื่อไม่ต้องเก็บระบบเดิมไว้ rollback แล้ว
