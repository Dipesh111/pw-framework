// Plugins: Docker Pipeline, HTML Publisher, JUnit, Credentials Binding, Timestamper
// Agent: Linux with Docker. The application is deployed elsewhere; this pipeline only runs the tests against BASE_URL.
// Credentials (create only the ones you use):
//   vm-ssh-key : "SSH Username with private key" (user ubuntu). Opens the tunnel to DB / Kafka / Jaeger on the VM (TEST_ENV=qa and USE_TUNNEL=true)
//   browserstack-creds | lambdatest-creds : Username/Password (EXECUTION != local)
//   qa-secrets-env : Secret file with DB_URL=... / KAFKA_* lines (TEST_ENV=qa and USE_SECRETS_FILE=true)

def runPlaywright(String cmd) {
    def binds = []
    if (params.EXECUTION == 'browserstack') {
        binds << usernamePassword(credentialsId: 'browserstack-creds', usernameVariable: 'CLOUD_USERNAME', passwordVariable: 'CLOUD_ACCESS_KEY')
    } else if (params.EXECUTION == 'lambdatest') {
        binds << usernamePassword(credentialsId: 'lambdatest-creds', usernameVariable: 'CLOUD_USERNAME', passwordVariable: 'CLOUD_ACCESS_KEY')
    }
    def useSecrets = (params.TEST_ENV != 'local' && params.USE_SECRETS_FILE)
    if (useSecrets) {
        binds << file(credentialsId: 'qa-secrets-env', variable: 'SECRETS_FILE')
    }
    def shellCmd = useSecrets ? ('cp "$SECRETS_FILE" .env.secrets && ' + cmd) : cmd
    def extraEnv = []

    // SSH tunnel (same container as the tests, so localhost:<port> reaches the VM services)
    def useTunnel = (params.TEST_ENV != 'local' && params.USE_TUNNEL)
    if (useTunnel) {
        binds << sshUserPrivateKey(credentialsId: 'vm-ssh-key', keyFileVariable: 'SSH_KEY', usernameVariable: 'SSH_USER')
        shellCmd = 'ssh -i "$SSH_KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 ' +
                   "-f -N -L 15432:localhost:5432 -L 29092:localhost:29092 -L 16686:localhost:16686 \"\$SSH_USER@${params.VM_HOST.trim()}\" && sleep 2 && " + shellCmd
        extraEnv << 'DB_URL=postgres://shop:shop@localhost:15432/shop'
        extraEnv << 'KAFKA_BROKERS=localhost:29092'
        extraEnv << 'JAEGER_URL=http://localhost:16686'
    }

    if (params.TEST_ENV != 'local' && params.BASE_URL?.trim()) { extraEnv << "BASE_URL=${params.BASE_URL.trim()}" }
    withEnv(extraEnv) {
        if (binds) {
            withCredentials(binds) { sh shellCmd }
        } else {
            sh shellCmd
        }
    }
}

pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 75, unit: 'MINUTES')
        disableConcurrentBuilds()          // runs share one deployed environment and its test data
        buildDiscarder(logRotator(numToKeepStr: '30'))
    }

    parameters {
        choice(name: 'TEST_ENV',  choices: ['qa', 'local'], description: 'qa = the deployed environment (BASE_URL); local = an app already running on this machine (env/.env.local)')
        choice(name: 'EXECUTION', choices: ['local', 'browserstack', 'lambdatest'], description: 'local = browsers in the Playwright container; others = cloud grid (requires TEST_ENV=qa, the app must be publicly reachable)')
        choice(name: 'SUITE',     choices: ['all', 'ui', 'api', 'db', 'integration', 'smoke'], description: 'Which tests to run')
        choice(name: 'BROWSER',   choices: ['chromium', 'firefox', 'webkit'], description: 'Browser when EXECUTION=local')
        string(name: 'BASE_URL',  defaultValue: 'http://137.23.34.158:8080', description: 'Application URL for TEST_ENV=qa (ignored when TEST_ENV=local)')
        string(name: 'VM_HOST',   defaultValue: '137.23.34.158', description: 'VM address for the SSH tunnel (DB, Kafka, Jaeger)')
        string(name: 'GREP',      defaultValue: '', description: 'Optional --grep filter, e.g. @smoke')
        booleanParam(name: 'USE_TUNNEL', defaultValue: true, description: 'TEST_ENV=qa: open an SSH tunnel so DB, Kafka and Jaeger tests run (needs the vm-ssh-key credential)')
        booleanParam(name: 'USE_SECRETS_FILE', defaultValue: false, description: 'TEST_ENV=qa: load DB_URL / KAFKA_* from the qa-secrets-env secret file (alternative to the tunnel)')
    }

    triggers { cron('H 2 * * 1-5') }   // nightly, weekdays

    environment {
        CI = 'true'
        PW_RUNNER = 'pw-runner:1.66.1'    // built from Dockerfile.ci (Playwright image + ssh); keep the tag in sync with package.json
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
        TEST_ENV = "${params.TEST_ENV}"
        CLOUD_PROVIDER = "${params.EXECUTION == 'local' ? 'none' : params.EXECUTION}"
    }

    stages {
        stage('Validate') {
            steps {
                script {
                    if (params.EXECUTION != 'local' && params.TEST_ENV == 'local') {
                        error('Cloud browsers cannot reach an app running on this machine. Use TEST_ENV=qa with a publicly reachable BASE_URL.')
                    }
                }
            }
        }

        stage('Build runner image') {
            steps { sh 'docker build -t "$PW_RUNNER" -f Dockerfile.ci .' }
        }

        stage('Install, typecheck & test') {
            steps {
                script {
                    def ui = params.EXECUTION == 'local' ? [params.BROWSER] : ['cloud-chrome', 'cloud-firefox', 'cloud-webkit']
                    def projects
                    switch (params.SUITE) {
                        case 'ui':          projects = ui; break
                        case 'api':         projects = ['api']; break
                        case 'db':          projects = ['db']; break
                        case 'integration': projects = ['integration']; break
                        default:            projects = ui + ['api', 'db', 'integration']
                    }
                    def args = projects.collect { "--project=${it}" }.join(' ')
                    def grep = params.GREP?.trim() ?: (params.SUITE == 'smoke' ? '@smoke' : '')
                    if (grep) { args += " --grep \"${grep}\"" }

                    docker.image(env.PW_RUNNER).inside('--ipc=host --network=host -e HOME=/tmp') {
                        sh '[ -f package-lock.json ] && npm ci || npm install'
                        sh 'npm run typecheck'
                        runPlaywright("npx playwright test ${args}")
                    }
                }
            }
        }
    }

    post {
        always {
            junit testResults: 'reports/junit/*.xml', allowEmptyResults: true
            publishHTML(target: [
                reportDir: 'reports/html', reportFiles: 'index.html', reportName: 'Playwright Report',
                keepAll: true, alwaysLinkToLastBuild: true, allowMissing: true
            ])
            script {
                if (fileExists('allure-results')) {
                    docker.image(env.PW_RUNNER).inside('--ipc=host -e HOME=/tmp') {
                        sh 'npx allure generate ./allure-results || true'
                    }
                }
            }
            publishHTML(target: [
                reportDir: 'allure-report', reportFiles: 'index.html', reportName: 'Allure Report',
                keepAll: true, alwaysLinkToLastBuild: true, allowMissing: true
            ])
            archiveArtifacts artifacts: 'reports/**, test-results/**, allure-results/**, allure-report/**', allowEmptyArchive: true
            sh 'rm -f .env.secrets'
        }
        // failure { slackSend(...) / emailext(...) }  <- add notifications here
        cleanup { cleanWs() }
    }
}
