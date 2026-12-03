# Deploy Robot Shop to AKS with ACR and Azure Pipelines

The names used in this guide:

| What | Name |
|------|------|
| Resource group | `rg-day16` |
| Region | `eastus` |
| AKS cluster | `aks-day16` |
| ACR (registry) | `acrrobotshopyr01` |
| ACR login server | `acrrobotshopyr01.azurecr.io` |
| Kubernetes namespace | `robot-shop` |
| Helm release | `robot-shop` |

ACR names must be unique across all of Azure. If `acrrobotshopyr01` is taken (STEP 5), pick another name and replace `acrrobotshopyr01` everywhere in this guide and in `azure-pipelines.yml`.

## Order of Steps

```text
PART A - Prepare
  1. Install the tools and sign in to Azure
  2. Get the code

PART B - Create the Azure resources
  3. Create the resource group and AKS cluster
  4. Connect kubectl
  5. Create the Azure Container Registry (ACR)
  6. Attach the ACR to AKS

PART C - Build and push the images with Azure Pipelines (one-time setup)
  7. Create the Azure DevOps project
  8. Create the ACR service connection
  9. Check the names in azure-pipelines.yml
  10. Create a GitHub token for the pipeline
  11. Create and run the pipeline
  12. Check the images in ACR and the new values.yaml

PART D - Deploy and test
  13. Look at the chart
  14. Deploy the app with Helm
  15. Check the pods and services
  16. Open the store
  17. Clean up the old ingress and gateway (if you applied them)
  18. Scale and test

PART E - Keep it running
  19. Roll out a new version
  20. Clean up
```

The pipeline builds and pushes the images and updates `values.yaml`. You deploy to AKS yourself with Helm (STEP 14).

---

# PART A — Prepare

## STEP 1 — Install the Tools and Sign In to Azure
You need the Azure CLI, `kubectl`, Helm and Git.

**Easiest option:** use **Azure Cloud Shell** (Portal → the `>_` icon at the top → **Bash**). It already has all four, and you are already signed in. Skip to STEP 2.

**On your own machine:**
```bash
az version
az aks install-cli
curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash
helm version
git --version
```
Sign in and pick the subscription:
```bash
az login
az account list --output table
az account set --subscription "<subscription name or id>"
```

## STEP 2 — Get the Code
```bash
git clone https://github.com/arumullayaswanth/robot-shop.git
cd robot-shop
ls
```
You should see `azure-pipelines.yml` and the `AKS/helm` folder, plus one folder per service (`cart`, `catalogue`, `web` ...).

---

# PART B — Create the Azure Resources

## STEP 3 — Create the Resource Group and AKS Cluster
Reuse the cluster from Day 14 if it still exists:
```bash
az aks list --output table
```

**Terminal:**
```bash
az group create --name rg-day16 --location eastus
az aks create --resource-group rg-day16 --name aks-day16 --location eastus --node-count 2 --node-vm-size Standard_D2s_v4 --generate-ssh-keys
```
It takes about 10 minutes. If you get `MissingSubscriptionRegistration`, register the providers first (Day 14, STEP 7).

**Portal instead:**
1. Portal → search `Kubernetes services` → **+ Create** → **Kubernetes cluster**.
2. **Basics** tab:
   - **Resource group**: create new `rg-day16`
   - **Cluster preset configuration**: **Dev/Test**
   - **Kubernetes cluster name**: `aks-day16`
   - **Region**: `East US`
   - **Node size**: click **Change size** and pick one that isn't greyed out (`Standard_D2s_v4`)
   - **Node count**: `2`
3. **Networking** tab: leave the defaults.
4. **Review + create** → **Create**.

The app has 12 workloads. Two nodes with 2 vCPU and 8 GB RAM each is enough.

## STEP 4 — Connect kubectl
```bash
az aks get-credentials --resource-group rg-day16 --name aks-day16
kubectl get nodes
```
Both nodes should show `Ready`.

## STEP 5 — Create the Azure Container Registry (ACR)
The pipeline pushes the Robot Shop images here, and AKS pulls them from here.

**ACR name rules:** 5 to 50 characters, letters and numbers only (no dashes), and unique across all of Azure.

Check the name is free:
```bash
az acr check-name --name acrrobotshopyr01
```
`nameAvailable` must be `true`. If it is `false`, pick another name (for example `acrrobotshopyr02`) and use it everywhere instead.

**Terminal:**
```bash
az acr create --resource-group rg-day16 --name acrrobotshopyr01 --sku Basic --location eastus
az acr show --name acrrobotshopyr01 --query loginServer --output tsv
```
The second command prints the login server: `acrrobotshopyr01.azurecr.io`.

**Portal instead:**
1. Portal → search `Container registries` → **+ Create**.
2. **Basics** tab:
   - **Resource group**: `rg-day16`
   - **Registry name**: `acrrobotshopyr01`
   - **Location**: `East US`
   - **Pricing plan**: **Basic**
3. **Review + create** → **Create**. It takes about 1 minute.
4. Open the registry → **Overview** → check the **Login server** is `acrrobotshopyr01.azurecr.io`.

## STEP 6 — Attach the ACR to AKS
This gives the cluster the `AcrPull` role on the registry, so pods can pull images without pull secrets.
```bash
az aks update --resource-group rg-day16 --name aks-day16 --attach-acr acrrobotshopyr01
```
When it finishes you will see `AAD role propagation done`.

Check the cluster has the role. First get the cluster's kubelet identity ID:
```bash
az aks show --resource-group rg-day16 --name aks-day16 --query identityProfile.kubeletidentity.objectId -o tsv
```
Put that ID in place of `<kubelet-object-id>`:
```bash
az role assignment list --assignee <kubelet-object-id> --scope $(az acr show --name acrrobotshopyr01 --query id -o tsv) --query "[].roleDefinitionName" -o tsv
```
It should print `AcrPull`.

In the Portal: registry → **Access control (IAM)** → **Role assignments**. The cluster's kubelet identity should have **AcrPull**.

---

# PART C — Build and Push the Images with Azure Pipelines (One-Time Setup)
`azure-pipelines.yml` runs only when you start it by hand (`trigger: none`). Pushing to `master` does not start it. It has two stages:

| Stage | What it does |
|-------|--------------|
| **Build and push images to ACR** | Builds the 10 images (`rs-mongodb`, `rs-catalogue`, `rs-user`, `rs-cart`, `rs-mysql-db`, `rs-shipping`, `rs-ratings`, `rs-payment`, `rs-dispatch`, `rs-web`) and pushes each to ACR, tagged with the build number and `latest`. |
| **Update Helm values with new image tag** | Writes `acrrobotshopyr01.azurecr.io` and the build number into `AKS/helm/values.yaml` and commits it to GitHub. |

The pipeline does not deploy to AKS. You do that with Helm in STEP 14.

## STEP 7 — Create the Azure DevOps Project
Skip this if you already have a project.
1. Go to `https://dev.azure.com` and sign in with the same account as Azure.
2. Create an organization if it asks.
3. **+ New project** → **Project name**: `robot-shop` → **Visibility**: **Private** → **Create**.

**Free build minutes:** new organizations may need to request the free Microsoft-hosted parallel job before pipelines can run. If your first run says *No hosted parallelism has been purchased or granted*, request it with the form at `https://aka.ms/azpipelines-parallelism-request`. Approval can take a few working days.

## STEP 8 — Create the ACR Service Connection
The Build stage uses this to push images.
1. Azure DevOps → project `robot-shop` → **Project settings** (bottom left) → **Service connections** → **New service connection**.
2. Pick **Docker Registry** → **Next**.
3. **Registry type**: **Azure Container Registry**. **Authentication type**: **Service Principal** (or **Workload Identity federation** if offered).
4. **Subscription**: your subscription. **Azure container registry**: `acrrobotshopyr01`.
5. **Service connection name**: `acr-connection`.
6. Tick ✅ **Grant access permission to all pipelines** → **Save**.

## STEP 9 — Check the Names in azure-pipelines.yml
Open `azure-pipelines.yml` in the repo root. The variables at the top must match what you created:
```yaml
acrServiceConnection: "acr-connection"            # STEP 8
acrLoginServer: "acrrobotshopyr01.azurecr.io"    # STEP 5
```
If you changed anything, commit and push it:
```bash
git add azure-pipelines.yml
git commit -m "Set ACR for Azure Pipelines"
git push origin master
```

## STEP 10 — Create a GitHub Token for the Pipeline
The pipeline needs this to push the updated `values.yaml` back to GitHub.
1. GitHub → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Repository access**: **Only select repositories** → `arumullayaswanth/robot-shop`.
3. **Permissions** → **Contents**: **Read and write**.
4. **Generate token** and copy it. You only see it once.

## STEP 11 — Create and Run the Pipeline
1. Azure DevOps → **Pipelines** → **New pipeline** → **GitHub**. Approve the GitHub connection if asked.
2. Pick `arumullayaswanth/robot-shop`.
3. Choose **Existing Azure Pipelines YAML file** → branch `master`, path `/azure-pipelines.yml` → **Continue**.
4. Click **Variables** → **New variable**:
   - **Name**: `GITHUB_PAT`
   - **Value**: the token from STEP 10
   - Tick ✅ **Keep this value secret**
   - **OK** → **Save**
5. Click **Run**.
6. The first run may stop with *This pipeline needs permission to access a resource*. Click **View** → **Permit** for `acr-connection`.

How long it takes:
- **Build and push images to ACR**: about 10 to 15 minutes for all 10 images.
- **Update Helm values with new image tag**: under a minute.

## STEP 12 — Check the Images in ACR and the New values.yaml
```bash
az acr repository list --name acrrobotshopyr01 --output table
az acr repository show-tags --name acrrobotshopyr01 --repository rs-web --output table
```
You should see all 10 `rs-*` repositories. Each one has the build number tag and `latest`.

In GitHub, a new commit `Update Helm image tag to <build number> [skip ci]` should appear. Pull it:
```bash
git pull
sed -n '1,7p' AKS/helm/values.yaml
```
It should show:
```yaml
image:
  repo: acrrobotshopyr01.azurecr.io
  version: "<build number>"
```

---

# PART D — Deploy and Test

## STEP 13 — Look at the Chart
```bash
cd AKS/helm
ls
ls templates
cat values.yaml
```
- `Chart.yaml`, `values.yaml`, `ingress.yaml` and a `templates/` folder.
- `templates/` has one deployment and one service for each microservice. Redis is a StatefulSet.
- `image.repo` is `acrrobotshopyr01.azurecr.io` and `image.version` is the pipeline build number. If it still shows `robotshop` and `latest`, run `git pull` (STEP 12).
- `redis.storageClassName: default` uses the AKS `default` storage class (an Azure Disk).
- The `web` service is type `LoadBalancer` unless `nodeport` is true, so Azure gives it a public IP.

## STEP 14 — Deploy the App with Helm
Run it from inside `robot-shop/AKS/helm`. The `.` means "this folder is the chart".
```bash
az aks get-credentials --resource-group rg-day16 --name aks-day16
```
```bash
kubectl create namespace robot-shop
```
```bash
helm install robot-shop AKS/helm --namespace robot-shop

(OR)

helm install robot-shop --namespace robot-shop .
```

## STEP 15 — Check the Pods and Services
```bash
kubectl get pods -n robot-shop
kubectl get svc -n robot-shop
kubectl get pvc -n robot-shop
helm list -n robot-shop
```
- Wait until every pod is `Running`. The databases take the longest, around 2 to 3 minutes.
- `redis-0-...` PVC should be `Bound`.
- `helm list` shows the `robot-shop` release and its revision number.
- If a pod stays `Pending`, run `kubectl describe pod <name> -n robot-shop` and read the Events at the bottom.

Check the pods are using your ACR images:
```bash
kubectl get pods -n robot-shop -o 'custom-columns=POD:.metadata.name,IMAGE:.spec.containers[0].image'
```


## STEP 16 — Open the Store

**16.1 Get the link**
```bash
echo "http://$(az network public-ip list --resource-group MC_rg-day16_aks-day16_eastus --query "[?dnsSettings.fqdn!=null].dnsSettings.fqdn" -o tsv)"
```
It prints:
```text
http://robotshop-yr01.eastus.cloudapp.azure.com
```
Azure takes a minute or two to create it after the first install. If it prints only `http://`, wait and run it again.

The IP address works too:
```bash
kubectl get svc web -n robot-shop
```
Open `http://<EXTERNAL-IP>`. No port is needed.

**16.2 Find it in the Portal**
1. Search `Public IP addresses` at the top of the Portal.
2. Open the one whose IP matches `EXTERNAL-IP` from 16.1. It is named `kubernetes-...` and is in resource group `MC_rg-day16_aks-day16_eastus`.
3. **Overview** → **DNS name** shows `robotshop-yr01.eastus.cloudapp.azure.com`.

Don't change the DNS name in the Portal. Kubernetes manages it from `values.yaml`. To change it, edit `web.dnsLabel` and run `helm upgrade robot-shop --namespace robot-shop .`.

**16.3 Use the store**
Register a user, browse the catalogue, add items to the cart and check out. ✅

## STEP 17 — Clean Up the Old Ingress and Gateway (If You Applied Them)
The store only needs the `web` LoadBalancer from STEP 16.

`AKS/helm/ingress.yaml` uses the class `azure-application-gateway`. That needs the Application Gateway Ingress Controller add-on, which this cluster doesn't have, so the ingress never gets an `ADDRESS`. `AKS/helm/gateway.yaml` creates a second public IP on top of the LoadBalancer, and it isn't needed.

Remove both if you applied them:
```bash
kubectl delete ingress robot-shop -n robot-shop --ignore-not-found
kubectl delete -f AKS/helm/gateway.yaml --ignore-not-found
```
Check only the `web` LoadBalancer is left:
```bash
kubectl get ingress,gateway,svc -n robot-shop
```

## STEP 18 — Scale and Test
```bash
kubectl scale deployment web -n robot-shop --replicas=3
kubectl get pods -n robot-shop -l service=web
kubectl get pods -n robot-shop -o wide
kubectl logs -n robot-shop deploy/catalogue
```
Kill a pod and watch Kubernetes replace it:
```bash
kubectl delete pod -n robot-shop -l service=cart
kubectl get pods -n robot-shop -l service=cart
```

---

# PART E — Keep It Running

## STEP 19 — Roll Out a New Version
1. Change code and push to `master`.
2. Azure DevOps → **Pipelines** → open the pipeline → **Run pipeline** → branch `master` → **Run**. It builds the new images, pushes them to ACR and commits the new build number into `values.yaml`.
3. When the pipeline finishes, pull and upgrade:
```bash
cd robot-shop
git pull
cd AKS/helm
helm upgrade robot-shop --namespace robot-shop .
kubectl rollout status deployment/web -n robot-shop
```
Go back to the previous version if something breaks:
```bash
helm history robot-shop -n robot-shop
helm rollback robot-shop -n robot-shop
```
Always `git pull` before you push your own changes, because the pipeline commits to `master`.

## STEP 20 — Clean Up
Remove the app:
```bash
helm uninstall robot-shop --namespace robot-shop
kubectl delete namespace robot-shop
```
Delete everything, including the cluster, the ACR and every image in it:
```bash
az group delete --name rg-day16 --yes --no-wait
```
If you reused the Day 14 cluster, keep the resource group and remove only the registry:
```bash
az aks update --resource-group rg-day16 --name aks-day16 --detach-acr acrrobotshopyr01
az acr delete --resource-group rg-day16 --name acrrobotshopyr01 --yes
```
In Azure DevOps, you can also delete the pipeline and the `acr-connection` service connection, and revoke the GitHub token from STEP 10.

---

## Troubleshooting

| Symptom | Likely cause and fix |
|---------|---------------------|
| `az acr create` says the name is taken | ACR names are global. Pick another name, check it with `az acr check-name`, and replace `acrrobotshopyr01` in this guide and `azure-pipelines.yml`. |
| Pipeline says *No hosted parallelism has been purchased or granted* | Request the free parallel job (STEP 7) or use a self-hosted agent. |
| Pipeline says *This pipeline needs permission to access a resource* | Open the run → **View** → **Permit** (STEP 11). |
| Pipeline fails at **Build and push** | Wrong `acrServiceConnection` or `acrLoginServer` in `azure-pipelines.yml`, or the service connection isn't authorised for the pipeline. |
| Pipeline fails at **Write new tag to values.yaml** | `GITHUB_PAT` is missing, expired, or doesn't have **Contents: Read and write**. |
| `git push` rejected after a pipeline run | The pipeline committed `values.yaml`. Run `git pull` first, then push. |
| Pods use `robotshop/...` images, not ACR | `values.yaml` wasn't updated locally. Run `git pull`, then `helm upgrade` (STEP 19). |
| Pod `ImagePullBackOff` with `401 Unauthorized` | AKS isn't attached to the registry. Run STEP 6 again, then delete the pod. |
| Pod `ImagePullBackOff` with `not found` | That tag isn't in ACR. Compare `image.version` in `values.yaml` with `az acr repository show-tags --name acrrobotshopyr01 --repository rs-cart`. |
| Pod `Pending` | Not enough CPU or memory. Check `kubectl describe pod`, then add a node: `az aks scale --resource-group rg-day16 --name aks-day16 --node-count 3` |
| `redis` pod `Pending` | The PVC isn't bound. Check `kubectl get storageclass` and make sure `default` exists. |
| The link command prints only `http://` | Azure hasn't created the DNS name yet. Wait a minute and run it again. Check `web.dnsLabel` is set in `values.yaml`. |
| DNS name isn't created or `kubectl describe svc web -n robot-shop` shows a DNS label error | The label is already used by someone else in `eastus`. Change `web.dnsLabel` in `values.yaml`, then `helm upgrade`. |
| `kubectl get ingress` shows an empty `ADDRESS` | No controller handles that ingress class. You don't need it. Delete it (STEP 17). |
| Gateway URL returns `HTTP 500` | `gateway.yaml` sends traffic to `web` on 8080, but `web` listens on 80. You don't need the gateway. Delete it (STEP 17). |
| `EXTERNAL-IP` stays `<pending>` | Wait a few minutes. If it persists, check `kubectl describe svc web -n robot-shop` for quota errors. |
| Store loads but products are missing | `mongodb` or `catalogue` isn't ready yet. Check `kubectl get pods -n robot-shop`. |

---

## ✅ Remember
- One-time setup: AKS `aks-day16` → ACR `acrrobotshopyr01` → attach → `acr-connection` → `GITHUB_PAT` → create the pipeline.
- The pipeline runs only when you click **Run pipeline**. It builds the images, pushes them to ACR and updates `values.yaml`.
- You deploy with Helm: `git pull`, then `helm upgrade robot-shop --namespace robot-shop .` from `AKS/helm`.
- AKS pulls from ACR through `--attach-acr`. No pull secrets are needed.
- Use `helm rollback robot-shop -n robot-shop` to go back to the previous version.
- Only `web` is public. App and data services stay inside the cluster.
