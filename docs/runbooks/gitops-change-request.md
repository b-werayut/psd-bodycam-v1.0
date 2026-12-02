# แก้ manifest ใน gitops namespace `team3`

ขอแก้ manifest 4 ข้อด้านล่าง ทำที่ `gitops-dev-nwl` ก่อน แล้วทำซ้ำที่ `gitops-uat-nwl`

ส่วนที่ไม่อยู่ในเอกสารนี้ใช้ของเดิมทั้งหมด ชื่อ Deployment, Service, container, volume และ PVC ก็ใช้ชื่อเดิม ชื่อใหม่มีชื่อเดียวคือ Deployment ในข้อ 2

manifest ของ `psd-bwc-frontend` ไม่ต้องแก้ image ใหม่ฟัง port 80 เหมือนเดิม

| ข้อ | Deployment | ต้องแก้ |
|---|---|---|
| 1 | worker เดิม | เพิ่ม env `WORKER_ROLES` และตั้ง replicas เป็น 1 |
| 2 | `psd-bwc-web-backend-worker-media` | Deployment ใหม่ |
| 3 | `psd-bwc-web-backend` | เพิ่มขั้น migrate ถ้ายังไม่มี |
| 4 | `psd-bwc-web-backend` | เพิ่ม env `INITIAL_ADMIN_*` ของบัญชีผู้ดูแลระบบคนแรก |

## 1. worker เดิม

- เพิ่ม env `WORKER_ROLES=tracking,integration` ใน manifest ของ Deployment นี้ ห้ามใส่ใน ConfigMap หรือ Secret ที่ใช้ร่วมกับ api เพราะ worker แต่ละตัวใช้ค่าไม่เหมือนกัน
- replicas ต้องเป็น 1 งานของ worker นี้ถือ lock ใน Redis จึงทำงานได้ทีละ pod เดียว

```yaml
containers:
  - name: CHANGE_ME   # ใช้ชื่อ container เดิมใน manifest
    env:
      - name: WORKER_ROLES
        value: tracking,integration
```

## 2. `psd-bwc-web-backend-worker-media` (ใหม่)

worker นี้แปลงวิดีโอเป็น MP4 ด้วย ffmpeg แล้วเขียนไฟล์ลง PVC ให้ api อ่านไปให้ผู้ใช้ดาวน์โหลด

copy จาก worker เดิม แล้วแก้ดังนี้

- ชื่อ Deployment, label และ selector ต้องไม่ซ้ำกับ worker เดิม ถ้าซ้ำ สอง Deployment จะแย่ง pod กัน ชื่อ container ใช้ชื่อเดิมของ worker ได้
- env `WORKER_ROLES=media`
- mount PVC ตัวเดียวกับ api ที่ path เดียวกับ api และใช้ `securityContext` เหมือน api ถ้าใช้ PVC คนละตัว ผู้ใช้จะดาวน์โหลดไม่ได้ ถ้า PVC เป็น ReadWriteOnce pod นี้ต้องอยู่ node เดียวกับ api
- mount `emptyDir` ขนาด 10Gi ที่ `/tmp` ffmpeg เขียนไฟล์ MP4 ไว้ที่นี่ก่อน แล้วจึง copy ลง PVC
- image และ tag ต้องตรงกับ api เสมอ pipeline ของ backend อัปเดต tag ให้เฉพาะ Deployment ที่มันรู้จัก ให้ Deployment นี้อ้าง tag เดียวกับ api เช่นใช้ values key เดียวกัน ถ้า tag ค้างตัวเก่า pod จะ start ไม่ผ่าน

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: psd-bwc-web-backend-worker-media
  namespace: team3
  labels: { app: psd-bwc-web-backend-worker-media }
spec:
  replicas: 1
  selector:
    matchLabels: { app: psd-bwc-web-backend-worker-media }
  template:
    metadata:
      labels: { app: psd-bwc-web-backend-worker-media }
    spec:
      containers:
        - name: CHANGE_ME   # ใช้ชื่อ container เดียวกับ worker เดิมได้
          env:
            - name: WORKER_ROLES
              value: media
          volumeMounts:
            - { name: CHANGE_ME, mountPath: CHANGE_ME }   # name และ mountPath เดียวกับ api
            - { name: tmp, mountPath: /tmp }
      volumes:
        - name: CHANGE_ME   # ชื่อ volume เดียวกับ api
          persistentVolumeClaim:
            claimName: CHANGE_ME   # PVC ตัวเดียวกับ api
        - name: tmp
          emptyDir: { sizeLimit: 10Gi }
```

ส่วนที่ไม่ได้เขียนไว้ใน YAML นี้ เช่น image, command, envFrom, imagePullSecrets และ resources ให้ copy จาก worker เดิม

## 3. migrate ใน `psd-bwc-web-backend`

api และ worker จะไม่ start ถ้าตารางใน database ยังไม่ครบ จึงต้องรันคำสั่งนี้ก่อน api ทุกครั้งที่ deploy

```text
node dist/db/migrate.entry.js
```

ระบบเดิมใช้คำสั่งเดียวกัน ถ้า gitops มี initContainer หรือ Job นี้อยู่แล้วไม่ต้องแก้ ถ้ายังไม่มี ให้เพิ่มเป็น initContainer ของ api โดยใช้ image, tag และ env ชุดเดียวกับ api

```yaml
initContainers:
  - name: migrate
    command: ["node", "dist/db/migrate.entry.js"]
```

- รันซ้ำได้ ถ้าไม่มีอะไรต้องทำจะจบด้วย exit 0 และถ้ามีหลาย pod รันพร้อมกัน pod ที่มาทีหลังจะรอ
- รอบแรกบน database ใหม่ log บรรทัดสุดท้ายคือ `- all applied (18 migrations in total)`
- ระหว่างที่ migrate ยังไม่เสร็จ worker จะ restart ไปสองสามรอบ เป็นเรื่องปกติ

## 4. env ของบัญชีผู้ดูแลระบบคนแรกใน `psd-bwc-web-backend`

database ใหม่ยังไม่มีผู้ใช้ ตอน api start ถ้ามี env ชุดนี้และยังไม่มีบัญชี SUPER_ADMIN api จะสร้างบัญชีนี้ให้

| env | ต้องตั้ง | เงื่อนไข |
|---|---|---|
| `INITIAL_ADMIN_USERNAME` | ต้องตั้ง | 3 ถึง 50 ตัว ใช้ได้เฉพาะ `A-Z a-z 0-9 . _ @ -` |
| `INITIAL_ADMIN_FIRST_NAME` | ต้องตั้ง | ห้ามว่าง ไม่เกิน 200 ตัว |
| `INITIAL_ADMIN_PASSWORD` | ต้องตั้ง | 10 ถึง 200 ตัว |
| `INITIAL_ADMIN_LAST_NAME` | ไม่บังคับ | ไม่เกิน 200 ตัว |
| `INITIAL_ADMIN_EMAIL` | ไม่บังคับ | อีเมลที่ถูกรูปแบบ |

- ใส่ทุกตัวที่ตั้งไว้ใน Secret ที่ api ใช้อยู่ ห้ามเขียนรหัสผ่านเป็นค่าตรงใน manifest ค่าจริงขอจากทีมพัฒนา
- ถ้า api อ่าน Secret ด้วย `envFrom` เพิ่ม key ใน Secret อย่างเดียวพอ ถ้าอ่านด้วย `env` ให้เพิ่มตาม YAML ด้านล่าง
- worker ไม่อ่าน env ชุดนี้ ถ้า Secret นี้ใช้ร่วมกับ worker ก็ไม่มีผลอะไร
- ถ้าค่าไม่ผ่านเงื่อนไข api จะไม่ start และ log จะบอกชื่อ env ที่ผิด
- ถ้ามี SUPER_ADMIN อยู่แล้ว api จะไม่สร้างบัญชี เขียน warning ใน log แล้ว start ตามปกติ
- api หลาย pod start พร้อมกันได้ บัญชีถูกสร้างครั้งเดียว
- สร้างสำเร็จ log จะมีบรรทัด `created SUPER_ADMIN '<username>' (user id N) from INITIAL_ADMIN_PASSWORD - remove INITIAL_ADMIN_PASSWORD from the environment now`

```yaml
containers:
  - name: CHANGE_ME   # ใช้ชื่อ container เดิมใน manifest
    env:
      - name: INITIAL_ADMIN_USERNAME
        valueFrom:
          secretKeyRef: { name: CHANGE_ME, key: INITIAL_ADMIN_USERNAME }   # Secret ที่ api ใช้อยู่
      - name: INITIAL_ADMIN_FIRST_NAME
        valueFrom:
          secretKeyRef: { name: CHANGE_ME, key: INITIAL_ADMIN_FIRST_NAME }
      - name: INITIAL_ADMIN_PASSWORD
        valueFrom:
          secretKeyRef: { name: CHANGE_ME, key: INITIAL_ADMIN_PASSWORD }
```

เมื่อเข้าสู่ระบบด้วยบัญชีนี้ได้แล้ว ให้ลบ `INITIAL_ADMIN_PASSWORD` ออกจาก Secret และ manifest env ตัวอื่นค้างไว้ได้ ถ้าไม่มีรหัสผ่าน api จะไม่ใช้ค่าเหล่านี้

## ลำดับ apply

1. ข้อ 1 ถึง 4 apply พร้อมกันหลัง pipeline ของ backend อัปเดต tag ถ้า api และ worker ถูก scale เป็น 0 ไว้ ให้คืน replicas เป็น 1 ในขั้นนี้
2. หลัง pipeline ของ frontend อัปเดต tag ถ้า web ถูก scale เป็น 0 ไว้ ให้คืน replicas ในขั้นนี้
3. เมื่อทีมพัฒนาแจ้งว่าเข้าสู่ระบบได้แล้ว ลบ `INITIAL_ADMIN_PASSWORD` ตามท้ายข้อ 4

ห้ามคืน replicas ของ api และ worker ก่อน tag ของ backend อัปเดต image เดิมจะ migrate ตารางของระบบเดิมลง database ใหม่
